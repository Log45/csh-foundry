import { diagnosticFetch } from "./diagnostics";
import { diagnoseAccessTokenAudience } from "./oidc-audience-diagnostic";
import type { AuthStage } from "./auth-diagnostics";
// Server-only module: import only from route handlers. Never export tokens to components.
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";
import contract from "./openapi.json";

export class BoundaryError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
type AccessTokenProfile = "rfc9068" | "keycloak";
// Use the API's trusted provider policy rather than an independent Studio profile switch.
function providerPolicy(issuer: string, client: string, audience: string) {
  const raw = process.env.FOUNDRY_OIDC_PROVIDERS;
  if (raw === undefined)
    return {
      profile: "rfc9068" as AccessTokenProfile,
      algorithms: ["RS256", "ES256"],
    };
  try {
    const providers = JSON.parse(raw);
    if (!Array.isArray(providers) || providers.length > 8) throw new Error();
    const matches = providers.filter((p) => p?.issuer === issuer);
    if (matches.length !== 1) throw new Error();
    const p = matches[0];
    const profile =
      p.access_token_profile === undefined ? "rfc9068" : p.access_token_profile;
    const algorithms = p.algorithms === undefined ? ["RS256"] : p.algorithms;
    if (
      !["rfc9068", "keycloak"].includes(profile) ||
      p.audience !== audience ||
      !Array.isArray(p.clients) ||
      !p.clients.includes(client) ||
      !Array.isArray(algorithms) ||
      algorithms.length === 0 ||
      !algorithms.every((a: unknown) => a === "RS256" || a === "ES256")
    )
      throw new Error();
    return {
      profile: profile as AccessTokenProfile,
      algorithms: algorithms as string[],
    };
  } catch {
    throw new BoundaryError(503, "invalid_oidc_provider_configuration");
  }
}
export function config() {
  const origin = new URL(process.env.STUDIO_ORIGIN ?? "http://127.0.0.1:3000");
  const issuer = process.env.STUDIO_OIDC_ISSUER;
  const client = process.env.STUDIO_OIDC_CLIENT_ID;
  const audience = process.env.STUDIO_API_AUDIENCE;
  if (
    process.env.STUDIO_ENVIRONMENT === "production" &&
    (!process.env.STUDIO_ORIGIN ||
      !process.env.STUDIO_API_ORIGIN ||
      origin.protocol !== "https:" ||
      !process.env.STUDIO_STATE_SECRET ||
      process.env.STUDIO_STATE_SECRET.length < 43)
  )
    throw new BoundaryError(503, "production_configuration_required");
  if (!issuer || !client || !audience)
    throw new BoundaryError(503, "authentication_not_configured");
  const loopback = (url: URL) =>
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    origin.protocol !== "https:" &&
    !(origin.protocol === "http:" && loopback(origin))
  )
    throw new BoundaryError(503, "invalid_origin");
  const provider = new URL(issuer);
  const test =
    process.env.STUDIO_TEST_LOOPBACK_OIDC === "true" &&
    process.env.NODE_ENV !== "production" &&
    loopback(provider);
  if (
    provider.protocol !== "https:" &&
    !(test && provider.protocol === "http:")
  )
    throw new BoundaryError(503, "https_issuer_required");
  if (
    provider.search ||
    provider.hash ||
    provider.username ||
    provider.password
  )
    throw new BoundaryError(503, "invalid_issuer");
  const api = new URL(process.env.STUDIO_API_ORIGIN ?? "http://127.0.0.1:8000");
  if (
    !["https:", "http:"].includes(api.protocol) ||
    api.username ||
    api.password ||
    api.search ||
    api.hash ||
    api.pathname !== "/"
  )
    throw new BoundaryError(503, "invalid_api_origin");
  if (
    api.protocol === "http:" &&
    !loopback(api) &&
    process.env.STUDIO_INTERNAL_HTTP !== "true"
  )
    throw new BoundaryError(503, "https_api_required");
  return {
    origin: origin.origin,
    issuer,
    client,
    audience,
    api: api.origin,
    secure: origin.protocol === "https:",
    ...providerPolicy(issuer, client, audience),
  };
}
export const random = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
export function equal(a: string, b: string) {
  return (
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
export interface Session {
  token: string;
  expires: number;
  csrf: string;
  tenant?: string;
  nameRequired?: boolean;
  revision?: number;
}
interface Login {
  state: string;
  nonce: string;
  verifier: string;
  expires: number;
}
const state = globalThis as typeof globalThis & {
  foundrySessions?: Map<string, Session>;
  foundryLogins?: Map<string, Login>;
};
export const sessions = (state.foundrySessions ??= new Map<string, Session>());
const logins = (state.foundryLogins ??= new Map<string, Login>());
function prune<T extends { expires: number }>(store: Map<string, T>) {
  for (const [key, value] of store)
    if (value.expires <= Date.now()) store.delete(key);
  if (store.size >= 1000) throw new BoundaryError(503, "session_capacity");
}
export function beginLogin() {
  prune(logins);
  const id = random(),
    login = {
      state: random(),
      nonce: random(),
      verifier: random(),
      expires: Date.now() + 300_000,
    };
  logins.set(digest(id), login);
  return { id, ...login };
}
export function consumeLogin(id: string, value: string) {
  const key = digest(id),
    login = logins.get(key);
  logins.delete(key);
  if (!login || login.expires <= Date.now() || !equal(login.state, value))
    throw new BoundaryError(401, "invalid_login_state");
  return login;
}
export function issueSession(
  token: string,
  expires: number,
  tenant?: string,
  nameRequired?: boolean,
) {
  prune(sessions);
  const id = random();
  sessions.set(digest(id), {
    token,
    expires: Math.min(expires, Date.now() + 3_600_000),
    csrf: random(),
    tenant,
    ...(nameRequired ? { nameRequired } : {}),
  });
  return id;
}
export function session(id?: string) {
  const found = id ? sessions.get(digest(id)) : undefined;
  if (!found || found.expires <= Date.now()) {
    if (id) sessions.delete(digest(id));
    throw new BoundaryError(401, "session_expired");
  }
  return found;
}
// All replicas use the same governed internal service. Memory storage is development only.
function durable() {
  if (
    process.env.STUDIO_ENVIRONMENT === "production" &&
    !process.env.STUDIO_STATE_SECRET
  )
    throw new BoundaryError(503, "session_store_required");
  return !!process.env.STUDIO_STATE_SECRET;
}
async function stateRequest(
  kind: "login" | "session",
  id: string,
  method: string,
  body?: { data: object; expires: number; revision?: number },
) {
  config();
  const response = await diagnosticFetch(
    "session_headers_ms",
    `${config().api}/internal/browser-state/${kind}/${digest(id)}`,
    {
      method,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${process.env.STUDIO_STATE_SECRET}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  ).catch(() => {
    throw new BoundaryError(503, "session_store_unavailable");
  });
  if (!response.ok)
    throw new BoundaryError(
      response.status === 401 ? 401 : response.status === 409 ? 409 : 503,
      response.status === 401 ? "session_expired" : "session_store_unavailable",
    );
  return JSON.parse(await bounded(response, 32768)) as {
    data: Session | Login;
    expires: number;
    revision: number;
  };
}
export async function beginBrowserLogin() {
  if (!durable()) return beginLogin();
  const login = {
    id: random(),
    state: random(),
    nonce: random(),
    verifier: random(),
    expires: Date.now() + 299_000,
  };
  await stateRequest("login", login.id, "PUT", {
    data: {
      state: login.state,
      nonce: login.nonce,
      verifier: login.verifier,
      expires: login.expires,
    },
    expires: login.expires,
  });
  return login;
}
export async function consumeBrowserLogin(id: string, value: string) {
  if (!durable()) return consumeLogin(id, value);
  const result = await stateRequest("login", id, "DELETE");
  const login = result.data as Login;
  if (result.expires <= Date.now() || !equal(login.state, value))
    throw new BoundaryError(401, "invalid_login_state");
  return login;
}
export async function issueBrowserSession(
  token: string,
  expires: number,
  tenant?: string,
  nameRequired?: boolean,
) {
  if (!durable()) return issueSession(token, expires, tenant, nameRequired);
  const id = random();
  const expiry = Math.min(expires, Date.now() + 3_599_000);
  await stateRequest("session", id, "PUT", {
    data: {
      token,
      csrf: random(),
      expires: expiry,
      tenant,
      ...(nameRequired ? { nameRequired } : {}),
    },
    expires: expiry,
  });
  return id;
}
export async function browserSession(id?: string) {
  if (!durable()) return session(id);
  if (!id) throw new BoundaryError(401, "session_expired");
  const result = await stateRequest("session", id, "GET");
  if (result.expires <= Date.now())
    throw new BoundaryError(401, "session_expired");
  return { ...(result.data as Session), revision: result.revision };
}
export async function revokeBrowserSession(id: string) {
  if (!durable()) {
    sessions.delete(digest(id));
    return;
  }
  try {
    await stateRequest("session", id, "DELETE");
  } catch (error) {
    if (!(error instanceof BoundaryError) || error.status !== 401) throw error;
  }
}
export async function selectBrowserTenant(
  id: string,
  value: Session,
  tenant: string,
) {
  if (!durable()) {
    value.tenant = tenant;
    delete value.nameRequired;
    return;
  }
  const { revision, nameRequired, ...data } = value;
  await stateRequest("session", id, "PATCH", {
    data: { ...data, tenant },
    expires: value.expires,
    revision,
  });
}
export function originCheck(request: Request) {
  if (
    request.headers.get("origin") !== config().origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new BoundaryError(403, "invalid_origin");
}
export function csrfCheck(request: Request, value: Session) {
  originCheck(request);
  if (!equal(request.headers.get("x-csrf-token") ?? "", value.csrf))
    throw new BoundaryError(403, "invalid_csrf");
}
export async function bounded(response: Response, limit = 5 * 1024 * 1024) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new BoundaryError(413, "payload_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString("utf8");
}
export async function input(request: Request, allowPipeline = false) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new BoundaryError(415, "json_required");
  const raw = await bounded(
    new Response(request.body),
    allowPipeline ? 524288 : 65536,
  );
  const value = JSON.parse(raw) as Record<string, unknown>;
  if (
    Buffer.byteLength(raw) > 65536 &&
    !(
      allowPipeline &&
      typeof value.path === "string" &&
      /^\/api\/v1\/pipelines(?:\/|$)/.test(value.path)
    )
  )
    throw new BoundaryError(413, "request_too_large");
  return value;
}
async function document(url: string, options: RequestInit = {}) {
  const port = process.env.STUDIO_OIDC_BACKCHANNEL_PORT;
  if (port) {
    const target = new URL(url);
    if (
      !/^\d+$/.test(port) ||
      Number(port) < 1024 ||
      Number(port) > 65535 ||
      target.protocol !== "https:" ||
      target.origin !== new URL(config().issuer).origin
    )
      throw new BoundaryError(503, "invalid_oidc_backchannel");
    target.port = port;
    url = target.href;
  }
  const result = await fetch(url, {
    ...options,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw new BoundaryError(502, "identity_provider_unavailable");
  return JSON.parse(await bounded(result, 262144));
}
export async function discovery() {
  const c = config();
  const data = await document(
    c.issuer.replace(/\/$/, "") + "/.well-known/openid-configuration",
  );
  if (
    data.issuer !== c.issuer ||
    !data.code_challenge_methods_supported?.includes("S256")
  )
    throw new BoundaryError(502, "invalid_discovery");
  for (const field of [
    "authorization_endpoint",
    "token_endpoint",
    "jwks_uri",
  ]) {
    const url = new URL(data[field]);
    if (
      url.origin !== new URL(c.issuer).origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new BoundaryError(502, "invalid_discovery");
  }
  if (data.end_session_endpoint) {
    const endpoint = new URL(data.end_session_endpoint);
    if (
      endpoint.origin !== new URL(c.issuer).origin ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.username ||
      endpoint.password
    )
      throw new BoundaryError(502, "invalid_discovery");
  }
  return data as {
    issuer: string;
    authorization_endpoint: string;
    token_endpoint: string;
    jwks_uri: string;
    end_session_endpoint?: string;
    scopes_supported?: string[];
  };
}
export async function brokerLogout() {
  if (process.env.STUDIO_BROKER_LOGOUT !== "true") return undefined;
  const c = config();
  const metadata = await discovery();
  if (!metadata.end_session_endpoint) return undefined;
  const endpoint = new URL(metadata.end_session_endpoint);
  endpoint.search = new URLSearchParams({
    client_id: c.client,
    post_logout_redirect_uri: c.origin,
  }).toString();
  return endpoint.href;
}
export async function authorization(login: ReturnType<typeof beginLogin>) {
  const c = config(),
    metadata = await discovery();
  const url = new URL(metadata.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: c.client,
    redirect_uri: c.origin + "/auth/callback",
    response_type: "code",
    scope:
      c.profile === "keycloak" &&
      process.env.STUDIO_OIDC_REQUEST_PROFILE === "true" &&
      Array.isArray(metadata.scopes_supported) &&
      metadata.scopes_supported.includes("profile")
        ? "openid profile"
        : "openid",
    state: login.state,
    nonce: login.nonce,
    code_challenge: digest(login.verifier),
    code_challenge_method: "S256",
    audience: c.audience,
  }).toString();
  return url;
}
export async function exchange(
  code: string,
  login: ReturnType<typeof consumeLogin>,
  stage: (value: AuthStage) => void = () => {},
) {
  stage("configuration");
  const c = config();
  stage("discovery");
  const metadata = await discovery();
  if (!code || code.length > 4096) throw new BoundaryError(401, "invalid_code");
  stage("token_exchange");
  const tokens = await document(metadata.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: c.client,
      code,
      redirect_uri: c.origin + "/auth/callback",
      code_verifier: login.verifier,
    }),
  });
  stage("token_response");
  if (
    tokens.token_type?.toLowerCase() !== "bearer" ||
    typeof tokens.access_token !== "string" ||
    typeof tokens.id_token !== "string" ||
    tokens.access_token.length > 16384 ||
    tokens.id_token.length > 16384
  )
    throw new BoundaryError(401, "invalid_token_response");
  stage("jwks");
  const jwks = (await document(metadata.jwks_uri)) as JSONWebKeySet;
  if (
    !Array.isArray(jwks.keys) ||
    jwks.keys.length < 1 ||
    jwks.keys.length > 32
  )
    throw new BoundaryError(401, "invalid_jwks");
  const keys = createLocalJWKSet(jwks);
  stage("id_token");
  const id = await jwtVerify(tokens.id_token, keys, {
    issuer: c.issuer,
    audience: c.client,
    algorithms: ["RS256", "ES256"],
    requiredClaims: ["sub", "iat", "exp", "nonce"],
  });
  stage("id_token_binding");
  if (
    id.payload.nonce !== login.nonce ||
    (Array.isArray(id.payload.aud) &&
      id.payload.aud.length > 1 &&
      id.payload.azp !== c.client) ||
    (id.payload.azp !== undefined && id.payload.azp !== c.client)
  )
    throw new BoundaryError(401, "invalid_nonce");
  stage("access_token");
  await diagnoseAccessTokenAudience(
    tokens.access_token,
    keys,
    c.issuer,
    c.algorithms,
    c.audience,
  );
  const access = await jwtVerify(tokens.access_token, keys, {
    issuer: c.issuer,
    audience: c.audience,
    algorithms: c.algorithms,
    requiredClaims: [
      "sub",
      "exp",
      "iat",
      "jti",
      ...(c.profile === "rfc9068" ? ["client_id"] : []),
    ],
  });
  stage("access_token_binding");
  const p = access.payload,
    h = access.protectedHeader;
  const bindings = ["client_id", "azp"]
    .filter((key) => key in p)
    .map((key) => p[key]);
  const headers =
    c.profile === "keycloak"
      ? ["at+jwt", "application/at+jwt", "JWT"]
      : ["at+jwt", "application/at+jwt"];
  if (
    !headers.includes(h.typ ?? "") ||
    (c.profile === "keycloak" &&
      ((h.typ === "JWT" && !["Bearer", "bearer"].includes(p.typ as string)) ||
        ("typ" in p && !["Bearer", "bearer"].includes(p.typ as string)))) ||
    ["jku", "x5u", "jwk", "crit"].some((key) => key in h) ||
    p.sub !== id.payload.sub ||
    bindings.length === 0 ||
    bindings.some((value) => typeof value !== "string" || value !== c.client) ||
    (p.token_use !== undefined && p.token_use !== "access") ||
    !Number.isInteger(p.iat) ||
    !Number.isInteger(p.exp) ||
    (p.iat as number) >= (p.exp as number) ||
    typeof p.jti !== "string" ||
    !p.jti ||
    typeof p.sub !== "string" ||
    !p.sub.trim() ||
    p.sub.length > 512 ||
    (p.iat as number) > Date.now() / 1000
  )
    throw new BoundaryError(401, "invalid_access_token");
  // ID tokens are used only above; only the independently validated API access token is retained.
  const expires = (p.exp as number) * 1000;
  stage("personal_tenant");
  let workspace: Awaited<ReturnType<typeof personalWorkspace>>;
  try {
    workspace = await personalWorkspace(tokens.access_token);
  } catch (error) {
    throw new BoundaryError(
      error instanceof BoundaryError && error.status === 403 ? 403 : 502,
      "personal_tenant_onboarding_failed",
    );
  }
  stage("session_store");
  return issueBrowserSession(
    tokens.access_token,
    expires,
    workspace.tenant,
    workspace.nameRequired,
  );
}

export async function personalWorkspace(token: string, name?: string) {
  const result = (await callBackend(
    token,
    "/api/v1/security/personal-tenant",
    "POST",
    name === undefined ? undefined : { name },
  )) as { personal_tenant_id?: unknown; name_required?: unknown } | null;
  const tenant = result?.personal_tenant_id;
  const nameRequired = result?.name_required === true;
  if ((!isUuid(tenant) && tenant !== null) || (nameRequired && tenant !== null))
    throw new BoundaryError(502, "personal_tenant_onboarding_failed");
  return { tenant: tenant ?? undefined, nameRequired };
}
export function allowed(path: string, method: string) {
  if (
    path.length > 20000 ||
    !path.startsWith("/api/v1/") ||
    path.includes("#") ||
    path.includes("\\")
  )
    return false;
  const [pathname, search = ""] = path.split("?");
  const segments = pathname.split("/");
  try {
    if (
      segments.some((s) => {
        const d = decodeURIComponent(s);
        return d === "." || d === ".." || /[/%\\?#\x00-\x20]/.test(d);
      })
    )
      return false;
  } catch {
    return false;
  }
  if (
    pathname.startsWith("/api/v1/security/") &&
    !["/api/v1/security/me", "/api/v1/security/tenants"].includes(pathname)
  )
    return false;
  if (pathname === "/api/v1/tenant" || pathname === "/api/v1/openapi.json")
    return false;
  if (
    [...new URLSearchParams(search).keys()].some(
      (k) =>
        ![
          ...(pathname === "/api/v1/studio/search"
            ? [
                "q",
                "mode",
                "kind",
                "creator",
                "updated_after",
                "ontology_id",
                "object_type_id",
              ]
            : []),
          "days",
          "batch",
          "output",
          "limit",
          "offset",
          "cursor",
          "version",
          "version_id",
          "direction",
          "expected_version",
          "object_id",
          "expected_hash",
          "parent_id",
          "folder_id",
          "search",
          "shared",
          "scope",
          "project_id",
          "resource_type",
          "sort",
        ].includes(k),
    )
  )
    return false;
  return Object.entries(contract.paths).some(([template, ops]) => {
    const parts = template.split("/");
    return (
      method.toLowerCase() in ops &&
      parts.length === segments.length &&
      parts.every((p, i) =>
        p.startsWith("{") ? !!segments[i] : p === segments[i],
      )
    );
  });
}
export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
  );
}

export async function backend(
  value: Session,
  path: string,
  method = "GET",
  body?: unknown,
  tenant = value.tenant,
  share?: string,
) {
  if (!allowed(path, method))
    throw new BoundaryError(400, "unsupported_operation");
  return callBackend(value.token, path, method, body, tenant, share);
}

async function callBackend(
  token: string,
  path: string,
  method: string,
  body?: unknown,
  tenant?: string,
  share?: string,
) {
  const response = await diagnosticFetch(
    "backend_headers_ms",
    config().api + path,
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(tenant ? { "X-Tenant-ID": tenant } : {}),
        ...(share ? { "X-Resource-Share": share } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    },
  );
  const text = await bounded(response);
  if (!response.ok) {
    // Return only the backend's sanitized structured error, never transport details or tokens.
    let code = "backend_error";
    try {
      code = JSON.parse(text).error?.code ?? code;
    } catch {
      /* sanitized */
    }
    throw new BoundaryError(response.status, code);
  }
  return text
    ? response.headers.get("content-type")?.includes("application/json")
      ? (JSON.parse(text) as unknown)
      : text
    : null;
}
