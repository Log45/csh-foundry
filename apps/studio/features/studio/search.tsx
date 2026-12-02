"use client";
import { useEffect, useRef, useState } from "react";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import { useStudioContext } from "./state";
type Result = components["schemas"]["SearchResult"];
type Page = components["schemas"]["SearchPage"];
const base = "/api/v1/studio/search";

// Never persist queries or protected results. Each effect owns its response generation.
export function useSearch(
  api: Client,
  scope: string,
  params: string,
  enabled = true,
) {
  const [value, set] = useState<{
    key: string;
    page?: Page;
    error?: boolean;
  }>();
  const [refresh, revalidate] = useState(0);
  const identity = `${scope}:${params}:${refresh}:${enabled}`;
  const request = useRef({ identity, api, generation: 0 });
  if (request.current.identity !== identity || request.current.api !== api) {
    request.current = {
      identity,
      api,
      generation: request.current.generation + 1,
    };
  }
  // A -> B -> A and close -> reopen must never reuse earlier protected metadata.
  const key = `${identity}:${request.current.generation}`;
  const current = useRef(key);
  current.current = key;
  useEffect(() => {
    const focus = () => revalidate((n) => n + 1);
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const timer = setTimeout(() => {
      void api<Page>(`${base}?${params}`).then(
        (page) => {
          if (live && current.current === key) set({ key, page });
        },
        () => {
          if (live && current.current === key) set({ key, error: true });
        },
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, key, enabled, params]);
  const result = enabled && value?.key === key ? value : undefined;
  return {
    page: result?.page,
    error: result?.error,
    retry: () => revalidate((n) => n + 1),
  };
}

type Props = {
  api: Client;
  scope: string;
  ontology: string;
  navigate: (target: string) => void;
};
function useOpen(
  { api, scope, ontology, navigate }: Props,
  invalidate: () => void,
) {
  const studio = useStudioContext();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef({ scope, api, value: 0 });
  if (generation.current.scope !== scope || generation.current.api !== api) {
    generation.current = { scope, api, value: generation.current.value + 1 };
  }
  useEffect(() => {
    setFailed(false);
    setBusy(false);
  }, [scope]);
  async function open(item: Result, mode: "view" | "edit" | "run" = "view") {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const token = generation.current;
    try {
      const result = await api<components["schemas"]["SearchTarget"]>(
        `${base}/open`,
        "POST",
        {
          kind: item.kind,
          id: item.id,
          project_id: item.project_id,
          mode,
          ontology_id: item.ontology_id ?? (ontology || undefined),
          object_type_id: item.object_type_id ?? undefined,
          schema_version: item.schema_version ?? undefined,
          dataset_version_id: item.dataset_version_id ?? undefined,
        },
      );
      if (generation.current === token) {
        void studio?.refresh().catch(() => {});
        navigate(result.target);
      }
    } catch {
      if (generation.current === token) {
        setFailed(true);
        invalidate();
      }
    } finally {
      if (generation.current === token) setBusy(false);
    }
  }
  return { open, busy, failed };
}
function Label({ item }: { item: Result }) {
  return (
    <>
      <strong>{item.name}</strong>
      <span className="badge">
        {item.published
          ? "Published application"
          : item.resource_type === "APPLICATION"
            ? "Application draft"
            : item.resource_type}
      </span>
    </>
  );
}
function Status({ page, error, retry }: ReturnType<typeof useSearch>) {
  if (error)
    return (
      <p role="alert">
        Search unavailable. <button onClick={retry}>Retry search</button>
      </p>
    );
  if (!page) return <p role="status">Searching…</p>;
  if (!page.results.length) return <p role="status">No matching results.</p>;
  return null;
}
export function Quicksearch(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const [q, setQuery] = useState("");
  const [selected, select] = useState(0);
  const search = useSearch(
    props.api,
    props.scope,
    new URLSearchParams({ q, mode: "quick", limit: "12" }).toString(),
    visible,
  );
  const launch = useOpen(
    {
      ...props,
      scope: `${props.scope}:${visible}`,
      navigate: (target) => {
        close();
        props.navigate(target);
      },
    },
    search.retry,
  );
  function close() {
    dialog.current?.close();
    setVisible(false);
    restore.current?.focus();
  }
  useEffect(() => {
    const show = () => {
      if (dialog.current?.open) return;
      restore.current = document.activeElement as HTMLElement;
      setQuery("");
      select(0);
      setVisible(true);
      dialog.current?.showModal();
      input.current?.focus();
    };
    const keyboard = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === "j" &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey
      ) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("studio-search", show);
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("studio-search", show);
      window.removeEventListener("keydown", keyboard);
    };
  }, []);
  useEffect(() => {
    if (dialog.current?.open) close();
  }, [props.scope]);
  useEffect(() => {
    if (visible)
      document
        .getElementById(`quick-result-${selected}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [visible, selected, search.page]);
  return (
    <dialog
      ref={dialog}
      className="quicksearch"
      aria-labelledby="quicksearch-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="row">
        <h2 id="quicksearch-title">Quicksearch</h2>
        <button onClick={close}>Close search</button>
      </div>
      <label>
        Search titles
        <input
          ref={input}
          value={q}
          maxLength={200}
          role="combobox"
          aria-expanded={!!search.page?.results.length}
          aria-controls="quicksearch-results"
          aria-autocomplete="list"
          aria-activedescendant={
            search.page?.results[selected]
              ? `quick-result-${selected}`
              : undefined
          }
          onChange={(e) => {
            setQuery(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            const count = search.page?.results.length ?? 0;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              select((n) =>
                count
                  ? (n + (e.key === "ArrowDown" ? 1 : count - 1)) % count
                  : 0,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              const item = search.page?.results[selected];
              if (item) void launch.open(item, item.published ? "run" : "view");
              else {
                close();
                props.navigate(
                  `/?workspace=search&search_q=${encodeURIComponent(q)}`,
                );
              }
            }
          }}
        />
      </label>
      <Status {...search} />
      {launch.failed && (
        <p role="alert">
          This result is unavailable. Results have been refreshed.
        </p>
      )}
      <ul
        id="quicksearch-results"
        role="listbox"
        aria-label="Search suggestions"
      >
        {search.page?.results.map((item, i) => (
          <li
            role="option"
            id={`quick-result-${i}`}
            aria-selected={selected === i}
            key={`${item.kind}:${item.id}:${item.project_id ?? ""}:${item.ontology_id ?? ""}:${item.object_type_id ?? ""}`}
          >
            <button
              disabled={launch.busy}
              onFocus={() => select(i)}
              onClick={() =>
                void launch.open(item, item.published ? "run" : "view")
              }
            >
              <Label item={item} />
            </button>
          </li>
        ))}
      </ul>
      <button
        onClick={() => {
          close();
          props.navigate(
            `/?workspace=search&search_q=${encodeURIComponent(q)}`,
          );
        }}
      >
        View all search results
      </button>
    </dialog>
  );
}
const keys = [
  "q",
  "kind",
  "resource_type",
  "project_id",
  "folder_id",
  "creator",
  "updated_after",
  "offset",
  "ontology_id",
  "object_type_id",
] as const;
function read() {
  const url = new URLSearchParams(window.location.search);
  return Object.fromEntries(
    keys.map((key) => [key, url.get(`search_${key}`) ?? ""]),
  );
}
export function Search(props: Props) {
  const [params, setParams] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    const sync = () => {
      const next = read();
      setParams(next);
      setDraft(next);
      setReady(true);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const query = new URLSearchParams(
    Object.entries(params).filter(([, v]) => !!v),
  );
  query.set("limit", "25");
  const search = useSearch(props.api, props.scope, query.toString(), ready);
  const launch = useOpen(props, search.retry);
  function navigate(values: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const key of keys) {
      if (values[key]) url.searchParams.set(`search_${key}`, values[key]);
      else url.searchParams.delete(`search_${key}`);
    }
    props.navigate(url.pathname + url.search);
  }
  const field = (key: string, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        maxLength={key === "q" && draft.kind === "object" ? 8192 : 200}
        value={draft[key] ?? ""}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <section aria-label="Search" className="panel search-page">
      <h2>Search</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigate({ ...draft, offset: "" });
        }}
      >
        {field("q", "Search names and descriptions")}
        <div className="search-filters">
          <label>
            Result type
            <select
              value={draft.kind || "all"}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
            >
              {[
                ["all", "All"],
                ["app", "Apps"],
                ["project", "Projects"],
                ["folder", "Folders"],
                ["resource", "Resources"],
                ["object_type", "Object types"],
                ["object", "Objects"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Resource type
            <select
              value={draft.resource_type ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, resource_type: e.target.value })
              }
            >
              {[
                "",
                "DATASET",
                "APPLICATION",
                "ARTIFACT",
                "PIPELINE",
                "MAPPING",
                "MEDIA_SET",
                "FUNCTION",
                "AUTOMATION",
                "ONTOLOGY_OBJECT_TYPE",
                "ONTOLOGY_LINK_TYPE",
                "ONTOLOGY_ACTION",
                "ONTOLOGY_VERSION",
              ].map((value) => (
                <option key={value} value={value}>
                  {value || "All resource types"}
                </option>
              ))}
            </select>
          </label>
          {field("ontology_id", "Ontology ID (required for Objects)")}
          {field("object_type_id", "Object type ID (required for Objects)")}
          {field("project_id", "Project ID")}
          {field("folder_id", "Folder ID")}
          {field("creator", "Creator ID")}
          {field("updated_after", "Updated after (ISO time with timezone)")}
        </div>
        <button>Search results</button>
        <button type="button" onClick={() => navigate({})}>
          Clear filters
        </button>
      </form>
      <Status {...search} />
      {launch.failed && (
        <p role="alert">
          This result is unavailable. Results have been refreshed.
        </p>
      )}
      {search.page?.scope_notice && (
        <p role="status">{search.page.scope_notice}</p>
      )}
      {search.page?.explorer_target && (
        <button onClick={() => props.navigate(search.page!.explorer_target!)}>
          Continue in Object Explorer
        </button>
      )}
      <p>
        The All category includes apps, resources, dataset columns and active
        object types. Choose Objects and narrow by ontology and type to search
        instances.
      </p>
      <ul className="search-results">
        {search.page?.results.map((item) => (
          <li
            key={`${item.kind}:${item.id}:${item.project_id ?? ""}:${item.ontology_id ?? ""}:${item.object_type_id ?? ""}`}
          >
            <Label item={item} />
            <p>{item.description}</p>
            {item.ontology_id && (
              <p>
                {item.ontology_id} / {item.object_type_id} · schema{" "}
                {item.schema_version}
              </p>
            )}
            {item.dataset_version_id && (
              <p>Dataset version {item.dataset_version_id}</p>
            )}
            {!!item.matched_columns?.length && (
              <p>
                Matching columns: {item.matched_columns.join(", ")}
                {item.columns_truncated ? " (more columns match)" : ""}
              </p>
            )}
            {item.kind === "object_type" && (
              <button
                onClick={() =>
                  navigate({
                    kind: "object",
                    ontology_id: item.ontology_id!,
                    object_type_id: item.object_type_id!,
                    q: params.q ?? "",
                  })
                }
              >
                Search objects of this type
              </button>
            )}
            {!!item.file?.location.length && (
              <p>{item.file.location.map((p) => p.name).join(" / ")}</p>
            )}
            {item.updated_at && (
              <p>Updated {new Date(item.updated_at).toLocaleString()}</p>
            )}
            <div className="row">
              <button
                disabled={launch.busy}
                onClick={() => void launch.open(item)}
              >
                Open {item.name}
              </button>
              {item.file?.resource &&
                item.file.project &&
                ["owner", "editor"].includes(item.file.project.role) && (
                  <button
                    disabled={launch.busy}
                    onClick={() => void launch.open(item, "edit")}
                  >
                    Edit {item.name}
                  </button>
                )}
              {item.published && (
                <button
                  disabled={launch.busy}
                  onClick={() => void launch.open(item, "run")}
                >
                  Run {item.name}
                </button>
              )}
              {(item.kind === "project" || item.kind === "folder") && (
                <button
                  onClick={() =>
                    navigate({
                      ...params,
                      project_id: item.project_id ?? "",
                      folder_id: item.kind === "folder" ? item.id : "",
                      offset: "",
                    })
                  }
                >
                  Search within {item.name}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="row">
        <button
          disabled={!Number(params.offset)}
          onClick={() =>
            navigate({
              ...params,
              offset: String(Math.max(0, Number(params.offset) - 25)),
            })
          }
        >
          Previous results
        </button>
        <button
          disabled={search.page?.next_offset == null}
          onClick={() =>
            navigate({ ...params, offset: String(search.page?.next_offset) })
          }
        >
          More results
        </button>
      </div>
    </section>
  );
}
