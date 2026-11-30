"use client";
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
import { Manager } from "@/features/manager";
import { Explorer, Actions } from "@/features/explorer";
import { Observability } from "@/features/observability";
import { Operations } from "@/features/operations";
import { Brand } from "./brand";
const navigate = () =>
  window.dispatchEvent(new Event("workspace-navigation", { cancelable: true }));
export function Workspace() {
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
    [tab, setTab] = useState("manager"),
    [create, setCreate] = useState({
      id: "",
      name: "",
      namespace: "https://example.org/ontology/",
      version: "1.0.0",
    }),
    [offset, setOffset] = useState(0);
  useEffect(() => {
    const sync = () => {
      const view = new URLSearchParams(window.location.search).get("workspace");
      if (!view) setTab("manager");
      else if (
        [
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
  const projectScope = `${session?.tenant ?? ""}:${session?.me?.principal.principal_id ?? ""}:${session?.csrf ?? ""}`;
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
  async function loadSession(page = tenantOffset) {
    setSession(
      await browserRequest<BrowserSession>(`/auth/session?offset=${page}`),
    );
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
      list.some((o) => o.id === current) ? current : (list[0]?.id ?? ""),
    );
  }
  useEffect(() => {
    void task.run(loadSession);
    const listener = () => {
      setExpired(true);
      setSession(undefined);
      setOntologies([]);
      setActive(undefined);
    };
    window.addEventListener("session-expired", listener);
    return () => window.removeEventListener("session-expired", listener);
  }, []);
  useEffect(() => {
    if (session?.tenant) void task.run(loadOntologies);
  }, [session?.tenant, offset]);
  useEffect(() => {
    setActive(undefined);
    const selected = ontologies.find((o) => o.id === id);
    let valid = true;
    if (selected?.active_version)
      void api<Version>(
        `${ontologyPath(id)}/versions/${selected.active_version}`,
      )
        .then((v) => {
          if (valid) setActive(v);
        })
        .catch(() => {});
    return () => {
      valid = false;
    };
  }, [id, ontologies, api]);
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
  const navigation = [
    ["files", "Files", "project:read"],
    ["projects", "Projects", "project:read"],
    ["sharing", "Sharing", "tenant:read"],
    ["observability", "Lineage & observability", "project:read"],
    ["manager", "Ontology Manager", "schema:read"],
    ["explorer", "Objects & Object Sets", "object:query"],
    ["actions", "Actions", "action:invoke"],
    ["objects", "Details & aggregates", "object:read"],
    ["ingestion", "Ingestion", "ingestion:history"],
    ["semantic", "Semantic results", "semantic:history"],
  ].filter(([, , permission]) => can(permission));
  return (
    <div className="shell">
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
              void task.run(async () => {
                await auth("tenant", { tenant: e.target.value });
                setId("");
                setActive(undefined);
                setOntologies([]);
                await loadSession();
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
              session.tenants.length < 100 || tenantOffset >= 10000 || task.busy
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
              if (navigate()) setId(e.target.value);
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
        <nav aria-label="Workspaces">
          {navigation.map(([key, label]) => (
            <button
              key={key}
              aria-current={tab === key ? "page" : undefined}
              onClick={() => {
                if (navigate()) {
                  const url = new URL(window.location.href);
                  url.searchParams.set("workspace", key);
                  window.history.pushState(window.history.state, "", url);
                  setTab(key);
                }
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <p>PostgreSQL canonical registry</p>
          <button onClick={() => void task.run(loadSession)}>
            Refresh permissions
          </button>
          <button
            onClick={() =>
              void task.run(async () => {
                const result = (await auth("logout")) as { logout?: string };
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
        {session.tenant && can("ontology:create") && (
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
                  setTab("manager");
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
                setTab("projects");
              }}
              open={(ontology) => {
                if (!navigate()) return;
                setId(ontology);
                setTab("manager");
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
                setTab("manager");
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
        {tab !== "sharing" && id && session.tenant && (
          <div key={`${session.tenant}-${id}-${tab}`}>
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
                    Operational tools require an active published schema. Use
                    Ontology Manager to author, validate, publish and activate a
                    version.
                  </p>
                </Task>
              )}
            {active && tab === "explorer" && can("object:query") && (
              <Explorer api={api} id={id} schema={active.definition} />
            )}
            {active && tab === "actions" && can("action:invoke") && (
              <Actions api={api} id={id} schema={active.definition} can={can} />
            )}
            {active && ["objects", "ingestion", "semantic"].includes(tab) && (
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
  );
}
