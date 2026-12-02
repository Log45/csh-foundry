"use client";
import dynamic from "next/dynamic";
import { Quicksearch, Search } from "@/features/studio/search";
import {
  StudioContext,
  useStudio,
  type Identity,
} from "@/features/studio/state";
import {
  Home,
  Applications,
  Settings,
  StudioSidebar,
} from "@/features/studio/views";
import { ArtifactContext } from "@/features/artifacts";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  browserRequest,
  client,
  ontologyPath,
  type BrowserSession,
  type Ontology,
  type Version,
} from "@/lib/api";
import { Field, Notice, Task, useTask } from "./ui";
import { Sharing } from "@/features/sharing";
import { ShareClaim, usePendingInvitation } from "@/features/share-claim";
import { Files } from "@/features/files/browser";
import { Projects } from "@/features/projects";
const Manager = dynamic(() =>
  import("@/features/manager").then((m) => m.Manager),
);
const Explorer = dynamic(() =>
  import("@/features/explorer").then((m) => m.Explorer),
);
const Actions = dynamic(() =>
  import("@/features/explorer").then((m) => m.Actions),
);
import { Observability } from "@/features/observability";
const Operations = dynamic(() =>
  import("@/features/operations").then((m) => m.Operations),
);
import { Brand } from "./brand";
const navigate = () =>
  window.dispatchEvent(new Event("workspace-navigation", { cancelable: true }));
export function Workspace() {
  const [deepContext, setDeepContext] = useState("");
  const [tenantOffset, setTenantOffset] = useState(0);
  const [onboardingFailed, setOnboardingFailed] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const { invitation, clear: clearInvitation } = usePendingInvitation();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("signin") === "personal-tenant") {
      setOnboardingFailed(true);
      url.searchParams.delete("signin");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);
  const [session, setSession] = useState<BrowserSession>(),
    [expired, setExpired] = useState(false),
    [ontologies, setOntologies] = useState<Ontology[]>([]),
    [id, setId] = useState(""),
    [active, setActive] = useState<Version>(),
    [tab, setTab] = useState("home"),
    [create, setCreate] = useState({
      id: "",
      name: "",
      namespace: "https://example.org/ontology/",
      version: "1.0.0",
    }),
    [offset, setOffset] = useState(0);
  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.search);
      setDeepContext(
        [
          "explorer_type",
          "explorer_object",
          "explorer_schema",
          "manager_type",
          "manager_schema",
        ]
          .map((k) => params.get(k) ?? "")
          .join(":"),
      );
      const ontology = params.get("ontology");
      if (ontology) setId(ontology);
      const view = params.get("workspace");
      if (!view) setTab("home");
      else if (
        [
          "home",
          "applications",
          "search",
          "settings",
          "files",
          "projects",
          "sharing",
          "observability",
          "manager",
          "explorer",
          "actions",
          "objects",
          "ingestion",
          "semantic",
        ].includes(view)
      )
        setTab(view);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const projectScope = `${session?.tenant ?? ""}:${session?.me?.principal.principal_id ?? ""}:${session?.csrf ?? ""}:${session?.me?.policy_version ?? ""}`;
  const [projectContext, setProjectContext] = useState({ scope: "", id: "" });
  const rememberProject = useCallback(
    (projectId: string) => {
      setProjectContext((current) =>
        current.scope === projectScope && current.id === projectId
          ? current
          : { scope: projectScope, id: projectId },
      );
    },
    [projectScope],
  );
  const task = useTask(),
    api = useMemo(
      () => client(session?.csrf ?? "", session?.tenant ?? ""),
      [session?.csrf, session?.tenant],
    ),
    can = useCallback(
      (p: string) => !!session?.me?.permissions.includes(p),
      [session],
    );
  async function auth(operation: string, body?: unknown) {
    return browserRequest(`/auth/${operation}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": session?.csrf ?? "",
      },
      body: JSON.stringify(body ?? {}),
    });
  }
  const sessionRead = useRef(0);
  async function loadSession(page = tenantOffset) {
    const read = ++sessionRead.current;
    const next = await browserRequest<BrowserSession>(
      `/auth/session?offset=${page}`,
    );
    if (read !== sessionRead.current) return;
    if (
      next.tenant !== session?.tenant ||
      next.csrf !== session?.csrf ||
      next.me?.principal.principal_id !== session?.me?.principal.principal_id ||
      next.me?.policy_version !== session?.me?.policy_version
    ) {
      setOntologies([]);
      setActive(undefined);
      setId(new URLSearchParams(window.location.search).get("ontology") ?? "");
    }
    setSession(next);
    setExpired(false);
  }
  const tenantRef = useRef(session?.tenant);
  tenantRef.current = session?.tenant;
  const ontologyRead = useRef(0);
  async function loadOntologies() {
    const read = ++ontologyRead.current;
    const selectedTenant = session?.tenant;
    const list = await api<Ontology[]>(
      `/api/v1/ontologies?limit=100&offset=${offset}`,
    );
    if (tenantRef.current !== selectedTenant || read !== ontologyRead.current)
      return;
    setOntologies(list);
    setId((current) =>
      list.some(
        (o) =>
          o.id === new URLSearchParams(window.location.search).get("ontology"),
      )
        ? new URLSearchParams(window.location.search).get("ontology")!
        : list.some((o) => o.id === current)
          ? current
          : (list[0]?.id ?? ""),
    );
  }
  useEffect(() => {
    void task.run(loadSession);
    const listener = () => {
      sessionRead.current++;
      setPendingTheme(undefined);
      setExpired(true);
      setSession(undefined);
      setOntologies([]);
      setActive(undefined);
    };
    window.addEventListener("session-expired", listener);
    return () => window.removeEventListener("session-expired", listener);
  }, []);
  useEffect(() => {
    if (session?.tenant && can("ontology:read")) void task.run(loadOntologies);
  }, [session?.tenant, offset, can]);
  useEffect(() => {
    setActive(undefined);
    const selected = ontologies.find((o) => o.id === id);
    let valid = true;
    const params = new URLSearchParams(window.location.search);
    const deepSchema = params.get("explorer_schema");
    const deepType = params.get("explorer_type");
    const version =
      selected?.active_version ||
      (params.get("ontology") === id ? deepSchema : null);
    if (version) {
      const load = async () => {
        if (deepSchema && deepType) {
          await api("/api/v1/studio/search/open", "POST", {
            kind: "object_type",
            id: deepType,
            ontology_id: id,
            object_type_id: deepType,
            schema_version: deepSchema,
          });
        }
        return api<Version>(
          `${ontologyPath(id)}/versions/${encodeURIComponent(version)}`,
        );
      };
      void load()
        .then((v) => {
          if (valid) setActive(v);
        })
        .catch(() => {});
    }
    return () => {
      valid = false;
    };
  }, [id, ontologies, api, deepContext]);
  const studio = useStudio(api, projectScope, !!session?.tenant && !expired);
  const [pendingTheme, setPendingTheme] = useState<{
    theme: "light" | "dark";
  }>();
  const savingTheme = useRef(false);
  const landingScope = useRef("");
  const navigateTarget = useCallback((target: string, replace = false) => {
    if (!navigate()) return;
    const url = new URL(target, window.location.origin);
    if (url.pathname !== "/") {
      window.location.assign(url);
      return;
    }
    window.history[replace ? "replaceState" : "pushState"](
      window.history.state,
      "",
      url,
    );
    const ontology = url.searchParams.get("ontology");
    if (ontology) setId(ontology);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, []);
  const go = (key: string) =>
    navigateTarget(
      key === "published"
        ? "/?workspace=files&files_resource_type=APPLICATION"
        : `/?workspace=${key}`,
    );
  async function launch(
    item: Identity,
    mode: "view" | "edit" | "run" = "view",
  ) {
    if (!navigate()) return;
    const target = await studio.launch(item, mode, id || undefined);
    if (target) navigateTarget(target);
  }
  useEffect(() => {
    if (!studio.state || landingScope.current === projectScope) return;
    landingScope.current = projectScope;
    if (!new URLSearchParams(window.location.search).has("workspace")) {
      navigateTarget(`/?workspace=${studio.state.preferences.landing}`, true);
    }
  }, [studio.state, projectScope, navigateTarget]);
  useEffect(() => {
    if (!studio.state || pendingTheme) return;
    window.dispatchEvent(
      new CustomEvent("studio-theme", {
        detail: studio.state.preferences.theme,
      }),
    );
  }, [studio.state?.preferences.theme, projectScope, pendingTheme]);
  useEffect(() => {
    const changed = (event: Event) =>
      setPendingTheme({ theme: (event as CustomEvent).detail });
    window.addEventListener("studio-theme-change", changed);
    return () => window.removeEventListener("studio-theme-change", changed);
  }, []);
  useEffect(() => {
    if (!pendingTheme || !studio.state || studio.busy || savingTheme.current)
      return;
    const change = pendingTheme;
    savingTheme.current = true;
    void Promise.resolve(
      studio.save({ ...studio.state.preferences, theme: change.theme }),
    ).finally(() => {
      savingTheme.current = false;
      setPendingTheme((current) => (current === change ? undefined : current));
    });
  }, [pendingTheme, studio.state, studio.busy]);
  const visited = useRef("");
  useEffect(() => {
    const app = studio.state?.apps.find((a) => a.id === tab);
    if (
      !app ||
      !app.available ||
      (app.required_context !== "tenant" && !id) ||
      (app.required_context === "active_ontology" && !active)
    )
      return;
    const visit = `${projectScope}:${tab}:${window.location.search}`;
    if (visited.current === visit) return;
    visited.current = visit;
    // Mounted deep links and explicit navigation qualify; background data renders do not.
    void studio.launch({ kind: "app", id: tab }, "view", id || undefined);
  }, [tab, projectScope, id, !!active, !!studio.state]);
  if (!session || expired)
    return (
      <main className="login">
        <Brand subtitle="OPEN ONTOLOGY PLATFORM" />
        <h1>
          Your ontology.
          <br />
          Operational.
        </h1>
        <p>
          Author a shared model. Explore connected data.
          <br />
          Make governed changes with confidence.
        </p>
        {task.busy ? (
          <p role="status">Checking session…</p>
        ) : (
          <button
            className="primary"
            onClick={() =>
              void task.run(async () => {
                const result = await browserRequest<{ authorization: string }>(
                  "/auth/login",
                  { method: "POST" },
                );
                window.location.assign(result.authorization);
              })
            }
          >
            Sign in with OpenID Connect
          </button>
        )}
        {onboardingFailed && (
          <Notice>
            Personal workspace setup failed. Sign in again to retry.
          </Notice>
        )}
        {expired && <Notice>Your session expired. Sign in to continue.</Notice>}
        {task.error && !["session_expired"].includes(task.error) && (
          <Notice>{task.error}</Notice>
        )}
      </main>
    );
  if (session.nameRequired)
    return (
      <main className="login">
        <Brand subtitle="DEVELOPER WORKSPACE" />
        <h1>Name your workspace</h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void task.run(async () => {
              await auth("personal-tenant", { name: workspaceName.trim() });
              await loadSession(0);
            });
          }}
        >
          <Field label="Workspace name">
            <input
              required
              maxLength={200}
              value={workspaceName}
              onChange={(event) => setWorkspaceName(event.target.value)}
            />
          </Field>
          <button
            className="primary"
            disabled={task.busy || !workspaceName.trim()}
          >
            {task.busy ? "Creating workspace…" : "Create workspace"}
          </button>
        </form>
        {task.error && (
          <Notice>Could not create your workspace. Please try again.</Notice>
        )}
        <button
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              const result = (await auth("logout")) as { logout?: string };
              window.location.assign(result.logout ?? "/");
            })
          }
        >
          Sign out
        </button>
      </main>
    );
  if (invitation && session.tenant)
    return (
      <ShareClaim
        key={invitation.id}
        api={api}
        invitation={invitation}
        onAccepted={() => {
          clearInvitation();
          setTab("sharing");
        }}
        onDismiss={clearInvitation}
        onSignOut={async () => {
          const result = (await auth("logout")) as { logout?: string };
          window.location.assign(result.logout ?? "/");
        }}
      />
    );
  return (
    <StudioContext.Provider value={studio}>
      <div className="shell">
        <Quicksearch
          key={projectScope + ":" + tab}
          api={api}
          scope={projectScope}
          ontology={id}
          navigate={navigateTarget}
        />
        <a className="skip" href="#main">
          Skip to workspace
        </a>
        <aside>
          <Brand subtitle="DEVELOPER WORKSPACE" />
          <Field label="Tenant">
            <select
              disabled={task.busy}
              value={session.tenant ?? ""}
              onChange={(e) => {
                if (!navigate()) return;
                const tenant = e.target.value;
                void task.run(async () => {
                  sessionRead.current++;
                  setPendingTheme(undefined);
                  setSession(undefined);
                  setId("");
                  setActive(undefined);
                  setOntologies([]);
                  try {
                    await auth("tenant", { tenant });
                    window.history.replaceState(window.history.state, "", "/");
                    setTab("home");
                  } finally {
                    // Recover the actual session even if the switch is rejected.
                    await loadSession();
                  }
                });
              }}
            >
              <option value="" disabled>
                Select tenant
              </option>
              {session.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="row">
            <button
              disabled={tenantOffset === 0 || task.busy}
              onClick={() =>
                void task.run(async () => {
                  const n = Math.max(0, tenantOffset - 100);
                  setTenantOffset(n);
                  await loadSession(n);
                })
              }
            >
              Previous tenants
            </button>
            <button
              disabled={
                session.tenants.length < 100 ||
                tenantOffset >= 10000 ||
                task.busy
              }
              onClick={() =>
                void task.run(async () => {
                  const n = tenantOffset + 100;
                  setTenantOffset(n);
                  await loadSession(n);
                })
              }
            >
              More tenants
            </button>
          </div>
          <Field label="Ontology">
            <select
              value={id}
              onChange={(e) => {
                if (navigate()) {
                  const url = new URL(window.location.href);
                  url.searchParams.set("ontology", e.target.value);
                  navigateTarget(url.toString());
                }
              }}
            >
              <option value="" disabled>
                Select ontology
              </option>
              {ontologies.map((o) => (
                <option key={o.id}>{o.id}</option>
              ))}
            </select>
          </Field>
          <div className="row">
            <button
              disabled={!offset || task.busy}
              onClick={() => setOffset(Math.max(0, offset - 100))}
            >
              Previous
            </button>
            <button
              disabled={ontologies.length < 100 || task.busy}
              onClick={() => setOffset(offset + 100)}
            >
              More
            </button>
          </div>
          <StudioSidebar studio={studio} launch={launch} go={go} tab={tab} />
          <div className="sidebar-bottom">
            <p>PostgreSQL canonical registry</p>
            <button
              onClick={() =>
                void task.run(async () => {
                  await loadSession();
                  await studio.refresh();
                })
              }
            >
              Refresh permissions
            </button>
            <button
              onClick={() =>
                void task.run(async () => {
                  const result = (await auth("logout")) as { logout?: string };
                  sessionRead.current++;
                  setPendingTheme(undefined);
                  setSession(undefined);
                  setOntologies([]);
                  setActive(undefined);
                  if (result.logout) window.location.assign(result.logout);
                })
              }
            >
              Sign out
            </button>
          </div>
        </aside>
        <main id="main">
          <header>
            <div>
              <p className="eyebrow">
                {tab === "manager" ? "MODEL & GOVERN" : "EXPLORE & OPERATE"}
              </p>
              <h1>{id || "Welcome to Foundry"}</h1>
            </div>
            <span className="badge">
              {active
                ? `Active ${active.definition.version}`
                : "No active schema"}
            </span>
          </header>
          {studio.error &&
            !["home", "applications", "settings"].includes(tab) && (
              <Notice>{studio.error}</Notice>
            )}
          {studio.state?.apps.some((a) => a.id === tab && !a.available) && (
            <Notice>
              This app is unavailable with your current permissions.
            </Notice>
          )}
          {[
            "manager",
            "explorer",
            "actions",
            "objects",
            "ingestion",
            "semantic",
          ].includes(tab) &&
            !id && <Notice>Select an ontology to open this app.</Notice>}
          {task.error && <Notice>{task.error}</Notice>}
          {task.busy && <p role="status">Loading workspace…</p>}
          {!session.tenant && (
            <Task title="Choose your tenant">
              <p>Select an authorized tenant to open its ontologies.</p>
              {!session.tenants.length && (
                <p>
                  No enabled memberships. Ask a platform administrator to
                  provision access.
                </p>
              )}
            </Task>
          )}
          {session.tenant && tab === "search" && (
            <Search
              key={projectScope}
              api={api}
              scope={projectScope}
              ontology={id}
              navigate={navigateTarget}
            />
          )}
          {session.tenant && tab === "home" && (
            <Home
              key={projectScope}
              studio={studio}
              launch={launch}
              go={go}
              can={can}
            />
          )}
          {session.tenant && tab === "applications" && (
            <Applications
              key={projectScope}
              api={api}
              studio={studio}
              launch={launch}
              go={go}
              ontology={id}
              active={!!active}
            />
          )}
          {session.tenant && tab === "settings" && (
            <Settings key={projectScope} studio={studio} />
          )}
          {session.tenant && tab === "manager" && can("ontology:create") && (
            <details className="panel">
              <summary>Create ontology</summary>
              <div className="grid">
                {(["id", "name", "namespace", "version"] as const).map((k) => (
                  <Field key={k} label={`Ontology ${k}`}>
                    <input
                      value={create[k]}
                      onChange={(e) =>
                        setCreate({ ...create, [k]: e.target.value })
                      }
                    />
                  </Field>
                ))}
              </div>
              <button
                disabled={task.busy}
                onClick={() =>
                  void task.run(async () => {
                    await api("/api/v1/ontologies", "POST", {
                      ...create,
                      tenant_id: session.tenant,
                      object_types: [],
                      link_types: [],
                      action_types: [],
                    });
                    await loadOntologies();
                    setId(create.id);
                    navigateTarget(
                      `/?workspace=manager&ontology=${encodeURIComponent(create.id)}`,
                    );
                  })
                }
              >
                Create ontology draft
              </button>
            </details>
          )}
          {tab === "files" && session.tenant && can("project:read") && (
            <ArtifactContext.Provider
              value={{ csrf: session.csrf, tenant: session.tenant }}
            >
              <Files
                key={projectScope}
                api={api}
                can={can}
                session={session}
                manage={(id) => {
                  rememberProject(id);
                  go("projects");
                }}
                open={(ontology) => {
                  if (!navigate()) return;
                  setId(ontology);
                  navigateTarget(
                    `/?workspace=manager&ontology=${encodeURIComponent(ontology)}`,
                  );
                }}
              />
            </ArtifactContext.Provider>
          )}
          {tab === "projects" && session.tenant && can("project:read") && (
            <ArtifactContext.Provider
              value={{ csrf: session.csrf, tenant: session.tenant ?? "" }}
            >
              <Projects
                key={projectScope}
                api={api}
                can={can}
                initialProjectId={
                  projectContext.scope === projectScope ? projectContext.id : ""
                }
                onSelectionChange={rememberProject}
                open={(ontology) => {
                  if (!navigate()) return;
                  setId(ontology);
                  navigateTarget(
                    `/?workspace=manager&ontology=${encodeURIComponent(ontology)}`,
                  );
                }}
              />
            </ArtifactContext.Provider>
          )}
          {tab === "observability" && session.tenant && can("project:read") && (
            <Observability key={projectScope} api={api} />
          )}
          {tab === "sharing" && session.tenant && (
            <Sharing key={projectScope} api={api} session={session} />
          )}
          {[
            "manager",
            "explorer",
            "actions",
            "objects",
            "ingestion",
            "semantic",
          ].includes(tab) &&
            id &&
            session.tenant && (
              <div key={`${projectScope}-${id}-${tab}-${deepContext}`}>
                {tab === "manager" && can("schema:read") && (
                  <Manager
                    api={api}
                    id={id}
                    tenant={session.tenant}
                    can={can}
                    refresh={loadOntologies}
                  />
                )}
                {tab !== "manager" &&
                  tab !== "projects" &&
                  tab !== "files" &&
                  !active && (
                    <Task title="Publish and activate a schema">
                      <p>
                        Operational tools require an active published schema.
                        Use Ontology Manager to author, validate, publish and
                        activate a version.
                      </p>
                    </Task>
                  )}
                {active && tab === "explorer" && can("object:query") && (
                  <Explorer api={api} id={id} schema={active.definition} />
                )}
                {active && tab === "actions" && can("action:invoke") && (
                  <Actions
                    api={api}
                    id={id}
                    schema={active.definition}
                    can={can}
                  />
                )}
                {active &&
                  ["objects", "ingestion", "semantic"].includes(tab) && (
                    <Operations
                      kind={tab as "objects" | "ingestion" | "semantic"}
                      api={api}
                      id={id}
                      schema={active.definition}
                      can={can}
                    />
                  )}
              </div>
            )}
        </main>
      </div>
    </StudioContext.Provider>
  );
}
