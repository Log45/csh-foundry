"use client";
import { useEffect, useState } from "react";
import type { BrowserSession, Client } from "@/lib/api";
import { Field, Notice, useTask } from "@/components/ui";
import { Sharing } from "../sharing";
import { ResourceCreation, ResourceSharing } from "../projects";
import { AssetActions } from "./asset-actions";
import { browseFiles, writable, type BrowsePage, type FileEntry } from "./data";
import { fileLink, useFilesNavigation } from "./navigation";
import { ResourcePin } from "../studio/state";
import { ResourceOpener } from "./resource-opener";
const types = [
  "DATASET",
  "ARTIFACT",
  "PIPELINE",
  "MAPPING",
  "MEDIA_SET",
  "FUNCTION",
  "AUTOMATION",
  "APPLICATION",
  "ONTOLOGY_OBJECT_TYPE",
  "ONTOLOGY_LINK_TYPE",
  "ONTOLOGY_ACTION",
  "ONTOLOGY_VERSION",
];
const icons: Record<string, string> = {
  Project: "▣",
  Folder: "▰",
  DATASET: "▤",
  PIPELINE: "⌘",
  ARTIFACT: "▧",
  APPLICATION: "▦",
};
export function Files({
  api,
  can,
  session,
  open,
  manage,
}: {
  api: Client;
  can: (p: string) => boolean;
  session: BrowserSession;
  open: (ontology: string) => void;
  manage: (id: string) => void;
}) {
  const [nav, navigate, ready] = useFilesNavigation();
  const [result, setResult] = useState<{ query: string; page: BrowsePage }>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [filters, setFilters] = useState(false);
  const [newKind, setNewKind] = useState("");
  const [folderName, setFolderName] = useState("");
  const task = useTask();
  const query = JSON.stringify([
    nav.scope,
    nav.project_id,
    nav.folder_id,
    nav.search,
    nav.resource_type,
    nav.sort,
    nav.direction,
    nav.offset,
    refresh,
  ]);
  const page = result?.query === query ? result.page : undefined;
  const selected = page?.entries.find((e) => e.id === nav.selected);
  const [direct, setDirect] = useState<{
    id: string;
    entry: FileEntry;
    query: string;
  }>();
  const opened =
    page?.entries.find((e) => e.id === nav.opened && e.resource) ??
    (page && direct?.id === nav.opened && direct.query === query
      ? direct.entry
      : undefined);
  useEffect(() => {
    let live = true;
    setDirect(undefined);
    if (nav.opened && page && !page.entries.some((e) => e.id === nav.opened)) {
      void api<FileEntry>(
        `/api/v1/studio/resources/${encodeURIComponent(nav.opened)}`,
      )
        .then((entry) => {
          if (live) setDirect({ id: nav.opened, entry, query });
        })
        .catch(() => {
          if (live)
            setError(
              "Resource unavailable. It may have moved or access may have changed.",
            );
        });
    }
    return () => {
      live = false;
    };
  }, [api, nav.opened, page, query]);
  const project = page?.project;
  const editable =
    project?.state === "ACTIVE" &&
    ["owner", "editor"].includes(project.role) &&
    can("project:write") &&
    nav.scope !== "shared";
  useEffect(() => {
    const revalidate = () => setRefresh((n) => n + 1);
    window.addEventListener("focus", revalidate);
    return () => window.removeEventListener("focus", revalidate);
  }, []);
  function reload() {
    setRefresh((n) => n + 1);
    setNewKind("");
    navigate({ selected: "", opened: "" }, false);
  }
  useEffect(() => {
    if (!ready || nav.view === "incoming") return;
    let live = true;
    setResult(undefined);
    setError("");
    browseFiles(api, nav)
      .then((page) => {
        if (live) setResult({ query, page });
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api, query, nav.view, ready]);
  function enter(entry: FileEntry) {
    if (entry.kind === "project")
      navigate({ scope: "project", project_id: entry.id, folder_id: "" });
    else if (entry.kind === "folder")
      navigate({
        scope: "folder",
        project_id: entry.project_id,
        folder_id: entry.id,
      });
    else navigate({ opened: entry.id, selected: entry.id }, false);
  }
  function clear() {
    navigate({ search: "", resource_type: "", sort: "name", direction: "asc" });
  }
  return (
    <section className="files-workspace" aria-label="Files workspace">
      <header className="files-heading">
        <div>
          <p className="files-eyebrow">WORKSPACE</p>
          <h2>Files</h2>
        </div>
        <div className="row">
          <button onClick={() => setFilters(!filters)} aria-expanded={filters}>
            Filters
          </button>
          {project && (
            <button onClick={() => manage(project.id)}>
              Project settings & access
            </button>
          )}
          {editable && (
            <Field label="New">
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value)}
              >
                <option value="">New…</option>
                <option value="folder">Folder</option>
                <option value="resource">Resource or upload</option>
              </select>
            </Field>
          )}
        </div>
      </header>
      <nav className="files-tabs" aria-label="Files views">
        <button
          aria-current={
            nav.view === "files" && nav.scope !== "projects"
              ? "page"
              : undefined
          }
          onClick={() =>
            navigate({
              view: "files",
              scope: "all",
              project_id: "",
              folder_id: "",
            })
          }
        >
          All files
        </button>
        <button
          aria-current={nav.scope === "projects" ? "page" : undefined}
          onClick={() =>
            navigate({
              view: "files",
              scope: "projects",
              project_id: "",
              folder_id: "",
              resource_type: "",
            })
          }
        >
          Projects
        </button>
        {can("tenant:read") && (
          <button
            aria-current={nav.view === "incoming" ? "page" : undefined}
            onClick={() => navigate({ view: "incoming" })}
          >
            Shared with you
          </button>
        )}
      </nav>
      {nav.view === "incoming" ? (
        <>
          <p>
            Incoming tenant shares. This is not an inventory of all resources
            accessible through group membership.
          </p>
          <Sharing api={api} session={session} />
        </>
      ) : (
        <>
          <div className="files-quick">
            <button
              onClick={() =>
                navigate({
                  scope: "projects",
                  project_id: "",
                  folder_id: "",
                  resource_type: "",
                })
              }
            >
              <strong>▣ Projects</strong>
              <span>Browse your accessible Projects</span>
            </button>
            <button onClick={() => setFilters(true)}>
              <strong>▤ Resource types</strong>
              <span>Find datasets, pipelines and more</span>
            </button>
          </div>
          <div className="files-search">
            <Field label="Search accessible files">
              <input
                maxLength={200}
                placeholder="Search by name…"
                value={nav.search}
                onChange={(e) => navigate({ search: e.target.value })}
              />
            </Field>
          </div>
          <div
            className={`files-body ${filters ? "files-show-filters" : ""} ${selected ? "files-has-details" : ""}`}
          >
            <aside className="files-filters" aria-label="File filters">
              <h3>Filters</h3>
              <Field label="Resource type">
                <select
                  value={nav.resource_type}
                  onChange={(e) => navigate({ resource_type: e.target.value })}
                >
                  <option value="">All types</option>
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <Field label="Project ID filter">
                <input
                  value={nav.project_id}
                  onChange={(e) =>
                    navigate({
                      project_id: e.target.value,
                      folder_id: "",
                      scope: "all",
                    })
                  }
                  placeholder="Accessible Project ID"
                />
              </Field>
              <Field label="Sort by">
                <select
                  value={nav.sort}
                  onChange={(e) => navigate({ sort: e.target.value })}
                >
                  <option value="name">Name</option>
                  <option value="type">Type</option>
                  <option value="modified">Last modified</option>
                </select>
              </Field>
              <Field label="Sort direction">
                <select
                  value={nav.direction}
                  onChange={(e) => navigate({ direction: e.target.value })}
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
              </Field>
              <button onClick={clear}>Clear filters</button>
            </aside>
            <div className="files-center">
              <nav className="files-breadcrumbs" aria-label="File location">
                <button
                  onClick={() =>
                    navigate({ scope: "all", project_id: "", folder_id: "" })
                  }
                >
                  All files
                </button>
                {page?.breadcrumbs.map((part) => (
                  <button
                    key={part.id}
                    onClick={() =>
                      navigate({
                        scope: part.kind,
                        project_id: project!.id,
                        folder_id: part.kind === "folder" ? part.id : "",
                      })
                    }
                  >
                    {part.name}
                  </button>
                ))}
              </nav>
              {project && (
                <nav className="files-tabs" aria-label="Project contents">
                  <button
                    onClick={() =>
                      navigate({ scope: "project", folder_id: "" })
                    }
                  >
                    Files in Project
                  </button>
                  <button
                    onClick={() => navigate({ scope: "shared", folder_id: "" })}
                  >
                    Shared into this Project
                  </button>
                </nav>
              )}
              {project && !editable && (
                <p className="files-muted">Read-only location</p>
              )}
              {error && (
                <Notice>
                  Location unavailable or request failed: {error}.
                  <button onClick={() => setRefresh((n) => n + 1)}>
                    Retry
                  </button>
                </Notice>
              )}
              {!page && !error && (
                <p role="status" className="files-loading">
                  Loading accessible files…
                </p>
              )}
              {page &&
                ((nav.selected && !selected && !opened) ||
                  (nav.opened && !opened)) && (
                  <Notice>
                    Selected entry unavailable in this location. Reload or
                    browse to its current location.
                  </Notice>
                )}
              {page && !page.entries.length && (
                <div className="files-empty">
                  <h3>
                    {nav.search || nav.resource_type
                      ? "No matches"
                      : "This location is empty"}
                  </h3>
                  <p>Only accessible active entries are shown.</p>
                  <button onClick={clear}>Clear filters</button>
                </div>
              )}
              {page && !!page.entries.length && (
                <div className="files-table-scroll">
                  <table className="files-table">
                    <caption className="sr-only">Accessible files</caption>
                    <thead>
                      <tr>
                        <th scope="col">Select</th>
                        <th scope="col">Name</th>
                        <th scope="col">Type</th>
                        <th scope="col">Last modified</th>
                        <th scope="col">Modified by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.entries.map((entry) => (
                        <tr
                          key={`${entry.kind}:${entry.id}`}
                          aria-selected={selected?.id === entry.id}
                          onClick={(event) => {
                            if (
                              !(event.target as HTMLElement).closest(
                                "button, input, a",
                              )
                            )
                              navigate({ selected: entry.id }, false);
                          }}
                          onDoubleClick={() => enter(entry)}
                        >
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${entry.name}`}
                              checked={selected?.id === entry.id}
                              onChange={() =>
                                navigate(
                                  {
                                    selected:
                                      selected?.id === entry.id ? "" : entry.id,
                                  },
                                  false,
                                )
                              }
                            />
                          </td>
                          <td>
                            <div className="files-name">
                              <span aria-hidden="true">
                                {icons[entry.resource_type] ?? "◇"}
                              </span>
                              <div>
                                <button
                                  onClick={() => enter(entry)}
                                  aria-label={`Open ${entry.name}`}
                                >
                                  {entry.name}
                                </button>
                                <small>
                                  {entry.location
                                    .map((p) => p.name)
                                    .join(" / ") ||
                                    "Shared resource · owner location restricted"}
                                </small>
                              </div>
                            </div>
                          </td>
                          <td>{entry.resource_type}</td>
                          <td>
                            {entry.updated_at
                              ? new Date(entry.updated_at).toLocaleString()
                              : "—"}
                          </td>
                          <td>
                            <span
                              className="files-author"
                              title={entry.updated_by ?? undefined}
                            >
                              {entry.updated_by ?? "—"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {page?.paging_limit_reached && (
                <p role="status">
                  Browse limit reached. Narrow your search or filters to
                  continue.
                </p>
              )}
              <div className="files-pager">
                <button
                  disabled={!page || Number(nav.offset) <= 0}
                  onClick={() =>
                    navigate(
                      {
                        offset: String(Math.max(0, Number(nav.offset) - 50)),
                        selected: "",
                        opened: "",
                      },
                      false,
                    )
                  }
                >
                  Previous page
                </button>
                <span role="status">
                  {page
                    ? `${page.entries.length} entries · page ${Math.floor(Number(nav.offset) / 50) + 1}`
                    : ""}
                </span>
                <button
                  disabled={!page?.has_more || page.next_offset === null}
                  onClick={() =>
                    navigate(
                      {
                        offset: String(page!.next_offset),
                        selected: "",
                        opened: "",
                      },
                      false,
                    )
                  }
                >
                  Next page
                </button>
              </div>
            </div>
            {selected && (
              <aside className="files-inspector" aria-label="File details">
                <div className="row">
                  <h3>Details</h3>
                  <button onClick={() => navigate({ selected: "" }, false)}>
                    Close details
                  </button>
                </div>
                <h4>{selected.name}</h4>
                <p>
                  {selected.resource?.description ??
                    selected.project?.description}
                </p>
                <dl>
                  <dt>Type</dt>
                  <dd>{selected.resource_type}</dd>
                  <dt>Stable ID</dt>
                  <dd>
                    <code>{selected.id}</code>
                  </dd>
                  <dt>Location</dt>
                  <dd>
                    {selected.location.map((p) => p.name).join(" / ") ||
                      "Owner location restricted"}
                  </dd>
                  <dt>Owning Project</dt>
                  <dd>{selected.project?.name ?? selected.project_id}</dd>
                  <dt>Last modified</dt>
                  <dd>{selected.updated_at ?? "—"}</dd>
                </dl>
                <button
                  onClick={() =>
                    void task.run(() =>
                      navigator.clipboard.writeText(selected.id),
                    )
                  }
                >
                  Copy ID
                </button>
                <button
                  onClick={() =>
                    void task.run(() =>
                      navigator.clipboard.writeText(
                        String(fileLink({ ...nav, selected: selected.id })),
                      ),
                    )
                  }
                >
                  Copy link
                </button>
                <button onClick={() => enter(selected)}>Open selected</button>
                {task.error && <Notice>{task.error}</Notice>}
                {selected.project && (
                  <button onClick={() => manage(selected.project_id)}>
                    Project access
                  </button>
                )}
                {writable(selected, can) && selected.kind !== "project" && (
                  <AssetActions
                    key={`${selected.id}:${selected.resource?.revision ?? selected.folder?.revision}`}
                    api={api}
                    entry={selected}
                    reload={reload}
                  />
                )}
                {selected.resource &&
                  selected.project?.role === "owner" &&
                  can("project:manage") && (
                    <ResourceSharing
                      api={api}
                      resource={selected.resource}
                      reload={reload}
                    />
                  )}
              </aside>
            )}
          </div>
          {editable && newKind && (
            <section className="panel" aria-label="Create in this location">
              <button onClick={() => setNewKind("")}>Close creation</button>
              {newKind === "resource" ? (
                <ResourceCreation
                  api={api}
                  project={project!.id}
                  folder={nav.folder_id || null}
                  reload={reload}
                />
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void task.run(async () => {
                      await api(
                        `/api/v1/projects/${project!.id}/folders`,
                        "POST",
                        { name: folderName, parent_id: nav.folder_id || null },
                      );
                      setFolderName("");
                      reload();
                    });
                  }}
                >
                  <Field label="New folder name">
                    <input
                      required
                      maxLength={200}
                      value={folderName}
                      onChange={(e) => setFolderName(e.target.value)}
                    />
                  </Field>
                  <button disabled={task.busy}>Create folder</button>
                  {task.error && <Notice>{task.error}</Notice>}
                </form>
              )}
            </section>
          )}
          {opened?.resource && (
            <section className="panel" aria-label="Opened resource">
              <button onClick={() => navigate({ opened: "" }, false)}>
                Close editor
              </button>
              <h3>{opened.name}</h3>
              <ResourcePin id={opened.id} name={opened.name} />
              <ResourceOpener
                key={opened.id}
                api={api}
                resource={opened.resource}
                writable={writable(opened, can)}
                open={open}
              />
            </section>
          )}
        </>
      )}
    </section>
  );
}
