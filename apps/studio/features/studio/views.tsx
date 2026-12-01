"use client";
import { useEffect, useState } from "react";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import { Field, Notice } from "@/components/ui";
import type { App, Identity, Item, Preferences, Studio } from "./state";
type Launch = (item: Identity, mode?: "view" | "edit" | "run") => void;
export function StudioStatus({ studio }: { studio: Studio }) {
  return (
    <>
      {studio.error && <Notice>{studio.error}</Notice>}
      {!studio.state && (
        <p role="status">
          Loading Studio preferences…{" "}
          <button onClick={() => void studio.refresh().catch(() => {})}>
            Retry
          </button>
        </p>
      )}
    </>
  );
}
function Items({
  items,
  launch,
  studio,
  empty,
}: {
  items: Item[];
  launch: Launch;
  studio: Studio;
  empty: string;
}) {
  return items.length ? (
    <ul className="studio-items">
      {items.map((item) => (
        <li key={`${item.kind}:${item.id}`}>
          <button onClick={() => launch(item)}>{item.name}</button>
          {item.path && <small>{item.path}</small>}
          <button
            disabled={studio.busy}
            aria-label={`Unpin ${item.name}`}
            onClick={() => void studio.favorite(item, false)}
          >
            Unpin
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <p>{empty}</p>
  );
}
export function StudioSidebar({
  studio,
  launch,
  go,
  tab,
}: {
  studio: Studio;
  launch: Launch;
  go: (tab: string) => void;
  tab: string;
}) {
  const state = studio.state;
  function section(
    key: "recent" | "apps" | "resources",
    title: string,
    items: Item[],
    favorites: boolean,
  ) {
    if (!state) return null;
    const collapsed = (state.preferences.collapsed ?? []).includes(key);
    return (
      <section aria-label={title} className="studio-nav-section">
        <button
          aria-expanded={!collapsed}
          onClick={() =>
            void studio.save({
              ...state.preferences,
              collapsed: collapsed
                ? (state.preferences.collapsed ?? []).filter((x) => x !== key)
                : [...(state.preferences.collapsed ?? []), key],
            })
          }
        >
          {collapsed ? "▸" : "▾"} {title}
        </button>
        {!collapsed &&
          (items.length ? (
            <ul>
              {items.map((item) => {
                const index = items.findIndex(
                  (x) => x.kind === item.kind && x.id === item.id,
                );
                const move = (delta: number) => {
                  const next = [...state.favorites];
                  const from = next.findIndex(
                    (x) => x.kind === item.kind && x.id === item.id,
                  );
                  const neighbor = items[index + delta];
                  const to = next.findIndex(
                    (x) => x.kind === neighbor.kind && x.id === neighbor.id,
                  );
                  [next[from], next[to]] = [next[to], next[from]];
                  void studio.reorder(next);
                };
                return (
                  <li key={`${item.kind}:${item.id}`}>
                    <button onClick={() => launch(item)}>{item.name}</button>
                    {favorites && (
                      <div className="row">
                        <button
                          disabled={studio.busy || index <= 0}
                          aria-label={`Move ${item.name} up`}
                          onClick={() => move(-1)}
                        >
                          ↑
                        </button>
                        <button
                          disabled={studio.busy || index >= items.length - 1}
                          aria-label={`Move ${item.name} down`}
                          onClick={() => move(1)}
                        >
                          ↓
                        </button>
                        <button
                          disabled={studio.busy}
                          aria-label={`Unpin ${item.name}`}
                          onClick={() => void studio.favorite(item, false)}
                        >
                          Unpin
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">No items yet.</p>
          ))}
      </section>
    );
  }
  return (
    <nav aria-label="Workspaces">
      {["home", "files", "applications"].map((key) => (
        <button
          key={key}
          aria-current={tab === key ? "page" : undefined}
          onClick={() => go(key)}
        >
          {key[0].toUpperCase() + key.slice(1)}
        </button>
      ))}
      <button
        className="studio-search"
        onClick={() => window.dispatchEvent(new Event("studio-search"))}
      >
        Search
      </button>
      {section(
        "recent",
        "Recent apps",
        state?.recent
          .filter((x) => x.kind === "app")
          .slice(0, state.preferences.recent_app_count) ?? [],
        false,
      )}
      {section(
        "apps",
        "Favorite apps",
        state?.favorites.filter((x) => x.kind === "app") ?? [],
        true,
      )}
      {section(
        "resources",
        "Favorite resources",
        state?.favorites.filter((x) => x.kind === "resource") ?? [],
        true,
      )}
      <button
        aria-current={tab === "settings" ? "page" : undefined}
        onClick={() => go("settings")}
      >
        User settings
      </button>
    </nav>
  );
}
export function Home({
  studio,
  launch,
  go,
  can,
}: {
  studio: Studio;
  launch: Launch;
  go: (key: string) => void;
  can: (p: string) => boolean;
}) {
  const s = studio.state;
  return (
    <section aria-label="Home">
      <h2>Home</h2>
      <p>Return to your work or discover an app.</p>
      <StudioStatus studio={studio} />
      <div className="studio-cards">
        <section className="panel">
          <h3>Recent resources</h3>
          {s?.recent.some((x) => x.kind === "resource") ? (
            <ul>
              {s.recent
                .filter((x) => x.kind === "resource")
                .map((x) => (
                  <li key={x.id}>
                    <button onClick={() => launch(x)}>{x.name}</button>
                    {x.path && <small>{x.path}</small>}
                  </li>
                ))}
            </ul>
          ) : (
            <p>Open a resource in Files to see it here.</p>
          )}
        </section>
        <section className="panel">
          <h3>Favorite resources</h3>
          <Items
            items={s?.favorites.filter((x) => x.kind === "resource") ?? []}
            studio={studio}
            launch={launch}
            empty="Pin resources in Files to keep them close."
          />
        </section>
        <section className="panel">
          <h3>Favorite apps</h3>
          <Items
            items={s?.favorites.filter((x) => x.kind === "app") ?? []}
            studio={studio}
            launch={launch}
            empty="Pin apps from Applications."
          />
        </section>
        <section className="panel">
          <h3>Create and discover</h3>
          <button onClick={() => go("applications")}>
            Browse Applications
          </button>
          {can("project:write") && (
            <button onClick={() => go("files")}>Create in Files</button>
          )}
          {can("ontology:create") && (
            <button onClick={() => go("manager")}>Create ontology</button>
          )}
          <p>Creation uses existing governed Project and ontology flows.</p>
        </section>
      </div>
    </section>
  );
}
export function Applications({
  studio,
  launch,
  ontology,
  active,
  go,
  api,
}: {
  studio: Studio;
  launch: Launch;
  ontology: string;
  active: boolean;
  go: (key: string) => void;
  api?: Client;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const apps = studio.state?.apps ?? [];
  function reason(app: App) {
    return !app.available
      ? app.unavailable_reason
      : app.required_context !== "tenant" && !ontology
        ? "Select an ontology"
        : app.required_context === "active_ontology" && !active
          ? "Activate an ontology schema"
          : null;
  }
  return (
    <section aria-label="Applications">
      <h2>Applications</h2>
      <p>
        Built-in platform apps launch existing capabilities. Governed resources
        live in Files; published custom applications run from their resource.
      </p>
      <StudioStatus studio={studio} />
      <div className="row">
        <Field label="Filter applications">
          <input value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
        <Field label="App category">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {Array.from(new Set(apps.map((a) => a.category))).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="studio-cards">
        {apps
          .filter(
            (a) =>
              (!category || a.category === category) &&
              `${a.name} ${a.description}`
                .toLowerCase()
                .includes(query.toLowerCase()),
          )
          .map((app) => {
            const pinned = studio.state?.favorites.some(
              (x) => x.kind === "app" && x.id === app.id,
            );
            const unavailable = reason(app);
            return (
              <article className="panel" key={app.id}>
                <span aria-hidden="true" className="studio-app-icon">
                  {app.icon}
                </span>
                <small>{app.category} · Built-in</small>
                <h3>{app.name}</h3>
                <p>{app.description}</p>
                {unavailable && <p>{unavailable}</p>}
                <div className="row">
                  <button
                    disabled={!!unavailable}
                    onClick={() => launch({ kind: "app", id: app.id })}
                  >
                    Launch {app.name}
                  </button>
                  <button
                    disabled={!app.available || studio.busy}
                    aria-pressed={!!pinned}
                    onClick={() =>
                      void studio.favorite({ kind: "app", id: app.id }, !pinned)
                    }
                  >
                    {pinned ? "Unpin" : "Pin"} {app.name}
                  </button>
                </div>
              </article>
            );
          })}
      </div>
      {!apps.filter(
        (a) =>
          (!category || a.category === category) &&
          `${a.name} ${a.description}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ).length &&
        studio.state && <p>No matching apps.</p>}
      <CustomApplications api={api} launch={launch} go={go} />
    </section>
  );
}
export function Settings({ studio }: { studio: Studio }) {
  const [draft, setDraft] = useState<Preferences>();
  useEffect(() => {
    setDraft(studio.state?.preferences);
  }, [studio.state]);
  return (
    <section aria-label="User settings">
      <h2>User settings</h2>
      <p>
        Preferences are private to your user in this tenant and follow you
        across browsers.
      </p>
      <StudioStatus studio={studio} />
      {draft && (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            void studio.save(draft);
          }}
        >
          <Field label="Theme">
            <select
              value={draft.theme ?? ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  theme: (e.target.value || null) as Preferences["theme"],
                })
              }
            >
              <option value="">Use browser preference</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Field>
          <Field label="Default landing page">
            <select
              value={draft.landing}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  landing: e.target.value as Preferences["landing"],
                })
              }
            >
              {["home", "files", "applications", "settings", "manager"].map(
                (key) => (
                  <option key={key} value={key}>
                    {key === "manager"
                      ? "Ontology Manager"
                      : key[0].toUpperCase() + key.slice(1)}
                  </option>
                ),
              )}
            </select>
          </Field>
          <Field label="Recent app count">
            <input
              type="number"
              min={0}
              max={10}
              value={draft.recent_app_count}
              onChange={(e) =>
                setDraft({ ...draft, recent_app_count: Number(e.target.value) })
              }
            />
          </Field>
          <label>
            <input
              type="checkbox"
              checked={draft.history_enabled}
              onChange={(e) =>
                setDraft({ ...draft, history_enabled: e.target.checked })
              }
            />{" "}
            Remember recent opens (up to 50)
          </label>
          <div className="row">
            <button disabled={studio.busy}>Save settings</button>
            <button
              type="button"
              disabled={studio.busy}
              onClick={() => void studio.clear()}
            >
              Clear recent history
            </button>
          </div>
          <p>
            Disabling history clears existing history. Search queries are not
            saved. Profile and identity-provider administration are outside
            these settings.
          </p>
        </form>
      )}
    </section>
  );
}

function CustomApplications({
  api,
  launch,
  go,
}: {
  api?: Client;
  launch: Launch;
  go: (key: string) => void;
}) {
  type File = components["schemas"]["FileEntry"];
  const [result, setResult] = useState<{
    api: Client;
    entries: File[];
    more: boolean;
  }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => {
      setResult(undefined);
      setFailed(false);
      if (api)
        void api<components["schemas"]["BrowsePage"]>(
          "/api/v1/files/browse?resource_type=APPLICATION&limit=12",
        )
          .then((page) => {
            if (live)
              setResult({ api, entries: page.entries, more: page.has_more });
          })
          .catch(() => {
            if (live) setFailed(true);
          });
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
    };
  }, [api]);
  const page = result?.api === api ? result : undefined;
  return (
    <section className="panel">
      <h3>Custom application resources</h3>
      <p>
        Governed declarative applications use the existing builder and published
        runtime. Run opens the latest authorized publication; drafts require
        publication first.
      </p>
      {failed ? (
        <p role="alert">Custom applications unavailable.</p>
      ) : !page ? (
        <p>Browse Files to discover authorized custom applications.</p>
      ) : !page.entries.length ? (
        <p>No custom applications yet.</p>
      ) : (
        <ul>
          {page.entries.map((r) => (
            <li key={r.id}>
              <strong>{r.name}</strong>
              <div className="row">
                <button onClick={() => launch({ kind: "resource", id: r.id })}>
                  View {r.name}
                </button>
                {r.project && ["owner", "editor"].includes(r.project.role) && (
                  <button
                    onClick={() =>
                      launch({ kind: "resource", id: r.id }, "edit")
                    }
                  >
                    Edit {r.name}
                  </button>
                )}
                <button
                  onClick={() => launch({ kind: "resource", id: r.id }, "run")}
                >
                  Run published {r.name}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => go("published")}>
        {page?.more
          ? "More custom applications in Files"
          : "Browse custom applications"}
      </button>
    </section>
  );
}
