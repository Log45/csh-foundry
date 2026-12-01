"use client";
import { useEffect, useState } from "react";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import { Notice } from "@/components/ui";
type Project = components["schemas"]["ProjectView"];
type Folder = components["schemas"]["FolderView"];
export type Destination = { project: Project; folder: Folder | null };
export function isWritable(project: Project) {
  return (
    project.state === "ACTIVE" && ["owner", "editor"].includes(project.role)
  );
}
// A bounded page at a time, including pages containing only read-only entries.
export function DestinationPicker({
  api,
  choose,
  createProject,
}: {
  api: Client;
  choose: (destination: Destination) => void;
  createProject?: () => void;
}) {
  const [project, setProject] = useState<Project>();
  const [path, setPath] = useState<Folder[]>([]);
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<(Project | Folder)[]>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const folder = path.at(-1) ?? null;
  useEffect(() => {
    let live = true;
    setRows(undefined);
    setError("");
    const url = project
      ? `/api/v1/projects/${project.id}/folders?limit=50&offset=${offset}${folder ? `&parent_id=${folder.id}` : ""}`
      : `/api/v1/projects?limit=50&offset=${offset}`;
    void api<(Project | Folder)[]>(url).then(
      (rows) => {
        if (live) setRows(rows);
      },
      (e) => {
        if (live) setError(e.message);
      },
    );
    return () => {
      live = false;
    };
  }, [api, project, folder, offset, revision]);
  return (
    <section aria-label="Creation destination">
      <h3>Choose a writable destination</h3>
      <p>
        {project
          ? [project.name, ...path.map((f) => f.name)].join(" / ")
          : "Your Projects"}
      </p>
      <button
        onClick={() => {
          setProject(undefined);
          setPath([]);
          setOffset(0);
        }}
      >
        Browse Projects
      </button>
      {project && (
        <button
          onClick={() => {
            setPath(path.slice(0, -1));
            setOffset(0);
          }}
        >
          Parent location
        </button>
      )}
      {error && (
        <Notice>
          {error}{" "}
          <button onClick={() => refresh((n) => n + 1)}>
            Retry destinations
          </button>
        </Notice>
      )}
      {!rows && !error && <p role="status">Loading destinations…</p>}
      {rows
        ?.filter((r) => ("role" in r ? isWritable(r) : r.state === "ACTIVE"))
        .map((r) => (
          <button
            key={r.id}
            onClick={() => {
              if ("role" in r) {
                setProject(r);
                setPath([]);
              } else setPath([...path, r]);
              setOffset(0);
            }}
          >
            {r.name}
          </button>
        ))}
      {rows &&
        !rows.some((r) =>
          "role" in r ? isWritable(r) : r.state === "ACTIVE",
        ) && (
          <p>
            No writable destinations on this page. Browse another page or create
            a Project.
          </p>
        )}
      <div className="row">
        <button disabled={!offset} onClick={() => setOffset(offset - 50)}>
          Previous destinations
        </button>
        <button
          disabled={!rows || rows.length < 50 || offset >= 10000}
          onClick={() => setOffset(offset + 50)}
        >
          Next destinations
        </button>
      </div>
      {offset >= 10000 && <p>Browse limit reached.</p>}
      {project && (
        <button
          disabled={!rows || !!error}
          onClick={() => choose({ project, folder })}
        >
          Use this destination
        </button>
      )}
      {createProject && <button onClick={createProject}>New Project</button>}
    </section>
  );
}
export async function revalidateDestination(
  api: Client,
  destination: Destination,
) {
  const project = await api<Project>(
    `/api/v1/projects/${destination.project.id}`,
  );
  if (!isWritable(project))
    throw new Error(
      "Destination is no longer writable. Choose another location.",
    );
  if (destination.folder) {
    const folder = await api<Folder>(
      `/api/v1/projects/${project.id}/folders/${destination.folder.id}`,
    );
    if (
      folder.state !== "ACTIVE" ||
      folder.revision !== destination.folder.revision
    )
      throw new Error(
        "Destination changed. Review and choose its current location.",
      );
  }
}
