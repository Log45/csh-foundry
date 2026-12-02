import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  allowed,
  authorization,
  backend,
  beginLogin,
  config,
  consumeLogin,
  csrfCheck,
  digest,
  exchange,
  issueSession,
  session,
  sessions,
  issueBrowserSession,
  browserSession,
  brokerLogout,
} from "../lib/server";
beforeEach(() => {
  vi.stubEnv("STUDIO_ORIGIN", "http://127.0.0.1:3000");
  vi.stubEnv("STUDIO_OIDC_ISSUER", "https://identity.example/realm");
  vi.stubEnv("STUDIO_OIDC_CLIENT_ID", "studio");
  vi.stubEnv("STUDIO_API_AUDIENCE", "foundry");
  sessions.clear();
});
it("fails closed during shared-session outages without admitting memory sessions", async () => {
  vi.stubEnv("STUDIO_STATE_SECRET", "s".repeat(43));
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(
    issueBrowserSession("private-token", Date.now() + 10000),
  ).rejects.toThrow("session_store_unavailable");
  await expect(browserSession("unknown")).rejects.toThrow(
    "session_store_unavailable",
  );
  expect(sessions.size).toBe(0);
});
it("requires durable credentials and HTTPS in the production profile", () => {
  vi.stubEnv("STUDIO_ENVIRONMENT", "production");
  vi.stubEnv("STUDIO_STATE_SECRET", "");
  expect(() => config()).toThrow("production_configuration_required");
});
it("rejects a broker logout endpoint outside the configured issuer origin", async () => {
  vi.stubEnv("STUDIO_BROKER_LOGOUT", "true");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        issuer: config().issuer,
        code_challenge_methods_supported: ["S256"],
        authorization_endpoint: config().issuer + "/authorize",
        token_endpoint: config().issuer + "/token",
        jwks_uri: config().issuer + "/keys",
        end_session_endpoint: "https://attacker.example/logout",
      }),
    ),
  );
  await expect(brokerLogout()).rejects.toThrow("invalid_discovery");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("server session boundary", () => {
  it("rejects expired, forged and logged-out sessions", () => {
    expect(() => session("forged")).toThrow();
    const id = issueSession("private-token", Date.now() + 50000);
    expect(session(id).token).toBe("private-token");
    expect([...sessions.keys()]).not.toContain(id);
    sessions.delete(digest(id));
    expect(() => session(id)).toThrow();
    const old = issueSession("old", Date.now() - 1);
    expect(() => session(old)).toThrow();
  });
  it("binds single-use login state to browser cookie", () => {
    const a = beginLogin();
    expect(() => consumeLogin("attacker", a.state)).toThrow();
    expect(consumeLogin(a.id, a.state).verifier).toBe(a.verifier);
    expect(() => consumeLogin(a.id, a.state)).toThrow();
    const b = beginLogin();
    expect(() => consumeLogin(b.id, "wrong")).toThrow();
    expect(() => consumeLogin(b.id, b.state)).toThrow();
  });
  it("requires exact Origin and per-session CSRF for all browser operations", () => {
    const s = session(issueSession("token", Date.now() + 10000));
    const r = (origin: string, csrf: string) =>
      new Request("http://127.0.0.1:3000/bff", {
        method: "POST",
        headers: { origin, "x-csrf-token": csrf },
      });
    expect(() => csrfCheck(r("https://attacker.example", s.csrf), s)).toThrow();
    expect(() => csrfCheck(r(config().origin, "wrong"), s)).toThrow();
    expect(() => csrfCheck(r(config().origin, s.csrf), s)).not.toThrow();
  });
  it.each([
    "/api/v1/ontologies/../security/me",
    "/api/v1/ontologies/%2e%2e/versions",
    "/api/v1/ontologies/%252f/versions",
    "https://evil.example/api/v1/ontologies",
    "/api/v1/security/roles",
    "/api/v1/ontologies/a/versions?url=https://evil.example",
    "/api/v1/ontologies/%2f%2fevil/versions",
  ])("blocks proxy target %s", (path) =>
    expect(allowed(path, "GET")).toBe(false),
  );
  it("forwards only server token and verified tenant to fixed API origin", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response('{"ok":true}', {
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    await backend(
      {
        token: "secret",
        expires: Date.now() + 10000,
        csrf: "csrf",
        tenant: "authorized",
      },
      "/api/v1/ontologies",
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "http://127.0.0.1:8000/api/v1/ontologies",
    );
    expect(fetch.mock.calls[0][1].headers).toEqual({
      Authorization: "Bearer secret",
      "X-Tenant-ID": "authorized",
    });
  });
});
async function provider(
  overrides: {
    nonce?: string;
    aud?: string;
    typ?: string;
    sub?: string;
    expired?: boolean;
  } = {},
) {
  const keys = await generateKeyPair("RS256"),
    jwk = await exportJWK(keys.publicKey);
  jwk.kid = "test";
  jwk.alg = "RS256";
  const login = beginLogin(),
    issuer = config().issuer;
  const id = await new SignJWT({ nonce: overrides.nonce ?? login.nonce })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer(issuer)
    .setSubject("operator")
    .setAudience("studio")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(keys.privateKey);
  const access = await new SignJWT({ client_id: "studio", jti: "one" })
    .setProtectedHeader({
      alg: "RS256",
      kid: "test",
      typ: overrides.typ ?? "at+jwt",
    })
    .setIssuer(issuer)
    .setSubject(overrides.sub ?? "operator")
    .setAudience(overrides.aud ?? "foundry")
    .setIssuedAt()
    .setExpirationTime(overrides.expired ? 1 : "5m")
    .sign(keys.privateKey);
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/v1/security/personal-tenant")) {
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        `Bearer ${access}`,
      );
      return Response.json({ personal_tenant_id: null });
    }
    if (url.endsWith("openid-configuration"))
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/keys",
        code_challenge_methods_supported: ["S256"],
      });
    if (url.endsWith("/keys")) return Response.json({ keys: [jwk] });
    expect(
      new URLSearchParams(init?.body as URLSearchParams).get("code_verifier"),
    ).toBe(login.verifier);
    return Response.json({
      access_token: access,
      id_token: id,
      token_type: "Bearer",
    });
  });
  vi.stubGlobal("fetch", mock);
  return { login, access };
}
it("completes Code + PKCE and stores only API access token server-side", async () => {
  const { login, access } = await provider();
  const url = await authorization(login);
  expect(url.searchParams.get("code_challenge")).toBe(digest(login.verifier));
  expect(url.searchParams.get("nonce")).toBe(login.nonce);
  const id = await exchange(
    "single-use-code",
    consumeLogin(login.id, login.state),
  );
  expect(session(id).token).toBe(access);
  expect(id).not.toContain(".");
});
it.each([
  { nonce: "wrong" },
  { aud: "another-api" },
  { typ: "JWT" },
  { sub: "other-subject" },
  { expired: true },
])("rejects invalid token binding %j", async (overrides) => {
  const { login } = await provider(overrides);
  await expect(exchange("code", login)).rejects.toThrow();
  expect(sessions.size).toBe(0);
});
it("rejects cross-origin discovery and unconfigured authentication", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        issuer: config().issuer,
        code_challenge_methods_supported: ["S256"],
        authorization_endpoint: "https://evil.example",
        token_endpoint: "https://evil.example",
        jwks_uri: "https://evil.example",
      }),
    ),
  );
  await expect(authorization(beginLogin())).rejects.toThrow();
  vi.stubEnv("STUDIO_OIDC_ISSUER", "");
  expect(() => config()).toThrow();
});

it("uses an explicit backchannel socket without changing public issuer or browser authorization", async () => {
  vi.stubEnv("STUDIO_OIDC_BACKCHANNEL_PORT", "8443");
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      issuer: config().issuer,
      code_challenge_methods_supported: ["S256"],
      authorization_endpoint: config().issuer + "/authorize",
      token_endpoint: config().issuer + "/token",
      jwks_uri: config().issuer + "/keys",
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const result = await authorization(beginLogin());
  expect(fetch.mock.calls[0][0]).toContain("https://identity.example:8443/");
  expect(result.href).toContain("https://identity.example/realm/authorize");
  vi.stubEnv("STUDIO_OIDC_BACKCHANNEL_PORT", "443");
  await expect(authorization(beginLogin())).rejects.toThrow(
    "invalid_oidc_backchannel",
  );
});

it("requests profile only for opted-in Keycloak clients with advertised support", async () => {
  vi.stubEnv(
    "FOUNDRY_OIDC_PROVIDERS",
    JSON.stringify([
      {
        id: "keycloak",
        issuer: "https://identity.example/realm",
        audience: "foundry",
        clients: ["studio"],
        access_token_profile: "keycloak",
      },
    ]),
  );
  const { issuer } = config();
  let scopes = ["openid", "profile"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        issuer,
        code_challenge_methods_supported: ["S256"],
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/keys",
        scopes_supported: scopes,
      }),
    ),
  );
  vi.stubEnv("STUDIO_OIDC_REQUEST_PROFILE", "");
  expect((await authorization(beginLogin())).searchParams.get("scope")).toBe(
    "openid",
  );
  vi.stubEnv("STUDIO_OIDC_REQUEST_PROFILE", "true");
  expect((await authorization(beginLogin())).searchParams.get("scope")).toBe(
    "openid profile",
  );
  scopes = ["openid"];
  expect((await authorization(beginLogin())).searchParams.get("scope")).toBe(
    "openid",
  );
});

it("allows C1 query parameters only on the generated search route", () => {
  expect(
    allowed(
      "/api/v1/studio/search?q=%25_%E6%9D%B1%E4%BA%AC&mode=quick&kind=all&limit=12",
      "GET",
    ),
  ).toBe(true);
  expect(
    allowed(
      "/api/v1/studio/search?creator=user&updated_after=2026-12-01T00%3A00%3A00Z",
      "GET",
    ),
  ).toBe(true);
  expect(allowed("/api/v1/projects?q=unrelated", "GET")).toBe(false);
  expect(
    allowed("/api/v1/studio/search?redirect=https://evil.invalid", "GET"),
  ).toBe(false);
});

it("allows C2 narrowing only on the governed search route", () => {
  expect(
    allowed(
      "/api/v1/studio/search?kind=object&ontology_id=manufacturing&object_type_id=Factory&q=FAC%2Fa",
      "GET",
    ),
  ).toBe(true);
  expect(allowed("/api/v1/projects?ontology_id=secret", "GET")).toBe(false);
  expect(
    allowed("/api/v1/studio/search?redirect=https://evil.invalid", "GET"),
  ).toBe(false);
});
