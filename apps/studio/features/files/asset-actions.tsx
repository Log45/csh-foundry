"use client";
import { useEffect, useState } from "react";
import type { Client } from "@/lib/api";
import { Field, Notice, useTask } from "@/components/ui";
import type { BrowsePage, FileEntry } from "./data";
export function AssetActions({
  api,
  entry,
  reload,
}: {
  api: Client;
  entry: FileEntry;
  reload: () => void;
}) {
  const asset = entry.resource ?? entry.folder;
  const [name, setName] = useState(entry.name);
  const [destination, setDestination] = useState(entry.parent_id ?? "");
  const [page, setPage] = useState<BrowsePage>();
  const [offset, setOffset] = useState(0);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const task = useTask();
  useEffect(() => {
    if (!picking) return;
    let live = true;
    setPage(undefined);
    setError("");
    const query = new URLSearchParams({
      scope: destination ? "folder" : "project",
      project_id: entry.project_id,
      limit: "50",
      offset: String(offset),
    });
    if (destination) query.set("folder_id", destination);
    api<BrowsePage>(`/api/v1/files/browse?${query}`)
      .then((p) => {
        if (live) setPage(p);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api, picking, destination, offset, entry.project_id]);
  if (!asset) return null;
  const path = entry.resource
    ? `/api/v1/resources/${entry.id}`
    : `/api/v1/projects/${entry.project_id}/folders/${entry.id}`;
  async function save(archive = false) {
    try {
      await api(
        archive ? `${path}/archive` : path,
        archive ? "POST" : "PATCH",
        archive
          ? { expected_revision: asset!.revision }
          : {
              name,
              expected_revision: asset!.revision,
              ...(entry.resource
                ? {
                    folder_id: destination || null,
                    description: entry.resource.description,
                  }
                : { parent_id: destination || null }),
            },
      );
      reload();
    } catch (e) {
      // Keep the last confirmed state. Explicit reload lets the user review conflicts.
      throw e;
    }
  }
  return (
    <details>
      <summary>Rename, move or archive</summary>
      {task.error && (
        <Notice>
          {task.error}. Reload and review the current revision before retrying.
        </Notice>
      )}
      <Field label="Asset name">
        <input
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <button onClick={() => setPicking(!picking)}>
        Choose destination within Project
      </button>
      {picking && (
        <section aria-label="Move destination">
          <p>
            Destination:{" "}
            {page?.breadcrumbs.map((p) => p.name).join(" / ") || "Project root"}
          </p>
          <button
            onClick={() => {
              setDestination("");
              setOffset(0);
            }}
          >
            Project root
          </button>
          {page?.breadcrumbs
            .filter((p) => p.kind === "folder")
            .map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setDestination(p.id);
                  setOffset(0);
                }}
              >
                {p.name}
              </button>
            ))}
          {error && <Notice>{error}</Notice>}
          {!page && !error && <p role="status">Loading destinations…</p>}
          {page?.entries
            .filter((e) => e.kind === "folder" && e.id !== entry.id)
            .map((e) => (
              <button
                key={e.id}
                onClick={() => {
                  setDestination(e.id);
                  setOffset(0);
                }}
              >
                {e.name}
              </button>
            ))}
          <button disabled={!offset} onClick={() => setOffset(offset - 50)}>
            Previous destinations
          </button>
          <button
            disabled={!page?.has_more}
            onClick={() => setOffset(offset + 50)}
          >
            Next destinations
          </button>
          <button onClick={() => setPicking(false)}>
            Use this destination
          </button>
        </section>
      )}
      <button
        disabled={task.busy || !name.trim()}
        onClick={() => void task.run(() => save())}
      >
        Save changes
      </button>
      <button
        disabled={task.busy}
        onClick={() => void task.run(() => save(true))}
      >
        Archive
      </button>
      <button onClick={reload}>Reload current state</button>
    </details>
  );
}
