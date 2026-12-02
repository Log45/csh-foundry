"use client";
import { useCreationTask } from "./files/creation-task";
import { useUploadReservation } from "./files/upload-reservation";
import { fileChecksum } from "@/lib/file-checksum";
import { useContext, useEffect, useState } from "react";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import { ArtifactContext } from "@/features/artifacts";
import { Field, Notice, Result, useTask } from "@/components/ui";

type Version = components["schemas"]["DatasetVersionView"];
export function CreateDatasetPanel({
  api,
  project,
  folder,
  reload,
  onCreated,
}: {
  api: Client;
  project: string;
  folder: string | null;
  reload: () => void;
  onCreated?: (resource: components["schemas"]["ResourceView"]) => void;
}) {
  const [name, setName] = useState("");
  const task = useCreationTask();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void task.run(async () => {
          const resource = await api<components["schemas"]["ResourceView"]>(
            `/api/v1/projects/${project}/datasets`,
            "POST",
            {
              name,
              folder_id: folder,
            },
          );
          setName("");
          if (onCreated) onCreated(resource);
          else reload();
        });
      }}
    >
      {task.error && (
        <Notice>
          {task.error}. Storage may be unavailable or access denied.
        </Notice>
      )}
      <Field label="New dataset name">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={200}
        />
      </Field>
      <button disabled={task.busy}>Create dataset</button>
    </form>
  );
}
export function DatasetPanel({
  api,
  dataset,
  writable,
  expanded = false,
  onBusyChange,
}: {
  api: Client;
  dataset: string;
  writable: boolean;
  expanded?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const context = useContext(ArtifactContext);
  const searchedVersion =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("dataset_version")
      : null;
  const [searched, setSearched] = useState<Version>();
  const [searchedError, setSearchedError] = useState(false);
  useEffect(() => {
    if (!searchedVersion) return;
    let live = true;
    let generation = 0;
    setSearched(undefined);
    setSearchedError(false);
    const refresh = () => {
      const token = ++generation;
      setSearchedError(false);
      setSearched(undefined);
      void api<Version>(
        `/api/v1/datasets/${dataset}/versions/${encodeURIComponent(searchedVersion)}`,
      ).then(
        (v) => {
          if (live && generation === token) setSearched(v);
        },
        () => {
          if (live && generation === token) setSearchedError(true);
        },
      );
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, [api, dataset, searchedVersion]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [offset, setOffset] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState("csv");
  const [preview, setPreview] = useState<
    components["schemas"]["DatasetPreview"] | null
  >(null);
  const [progress, setProgress] = useState("");
  const [validationJobs, setValidationJobs] = useState<
    Record<string, components["schemas"]["ExecutionJobView"]>
  >({});
  useEffect(() => {
    const active = Object.entries(validationJobs).filter(([, job]) =>
      ["QUEUED", "ADMITTED", "RUNNING", "CANCELLING"].includes(job.state),
    );
    if (!active.length) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        for (const [version, job] of active) {
          const status = await api<components["schemas"]["ExecutionJobView"]>(
            `/api/v1/execution/jobs/${job.id}`,
          );
          if (!current) return;
          setValidationJobs((previous) => ({ ...previous, [version]: status }));
          setProgress(
            `Validation ${status.state.toLowerCase()}${status.error ? `: ${status.error}` : ""}`,
          );
          if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(status.state))
            await load(0);
        }
      } catch {
        if (current)
          setProgress("Status unavailable; refresh validation to retry");
      }
    }, 2000);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, validationJobs]);
  const task = useTask();
  const reservation = useUploadReservation();
  useEffect(() => {
    onBusyChange?.(task.busy);
  }, [task.busy, onBusyChange]);
  const path = `/api/v1/datasets/${dataset}`;
  async function load(page = offset) {
    setPreview(null);
    setVersions([]);
    setVersions(
      await api<Version[]>(`${path}/versions?limit=50&offset=${page}`),
    );
  }
  async function transfer(version: string, operation: string, body?: File) {
    const response = await fetch(
      `/bff/artifacts?family=datasets&artifact=${dataset}&version=${version}&operation=${operation}`,
      {
        method: "POST",
        headers: {
          "x-csrf-token": context.csrf,
          "x-expected-tenant": context.tenant,
          "content-type": "application/octet-stream",
        },
        body,
      },
    );
    if (!response.ok)
      throw new Error((await response.json()).error?.code ?? "transfer_failed");
    return response;
  }
  return (
    <details open={expanded || !!searchedVersion || undefined}>
      <summary>Dataset versions, schema and preview</summary>
      {searchedVersion && (
        <p role="status">
          {searchedError
            ? "Searched dataset version is unavailable."
            : searched
              ? `Searched dataset version ${searched.id} · ${searched.state}`
              : "Checking searched dataset version…"}
        </p>
      )}
      {searched && <Result value={searched.result} />}
      {task.error && (
        <Notice>
          {task.error}. Check permissions and storage availability; pending
          uploads can be retried.
        </Notice>
      )}
      <p role="status">
        {task.error
          ? "Operation failed. Retry with the same file to recover its reservation, or load version history to check committed state. Closing keeps server data."
          : progress}
      </p>
      <button disabled={task.busy} onClick={() => void task.run(() => load())}>
        Load versions
      </button>
      {versions.map((v) => (
        <article key={v.id}>
          <p>
            Version {v.sequence} · {v.state} · {v.filename} · {v.size} bytes ·{" "}
            {v.media_type}
          </p>
          <p>
            Format: {v.format} · Source: {v.artifact_state} · Validated:{" "}
            {v.validated_at ?? "pending"}
          </p>
          <p>SHA-256: {v.checksum}</p>
          <p>
            {v.created_by} · {v.created_at}
          </p>
          {v.state === "PENDING" && writable && (
            <button
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  const job = await api<
                    components["schemas"]["ExecutionJobView"]
                  >(`${path}/versions/${v.id}/validate`, "POST", {});
                  setValidationJobs((previous) => ({
                    ...previous,
                    [v.id]: job,
                  }));
                  setProgress(`Validation ${job.state.toLowerCase()}`);
                  if (job.state === "SUCCEEDED" || job.state === "FAILED")
                    await load(0);
                })
              }
            >
              Refresh validation status
            </button>
          )}
          {writable && v.state === "PENDING" && (
            <button
              disabled={task.busy || !file}
              onClick={() =>
                void task.run(async () => {
                  if (
                    !file ||
                    file.name !== v.filename ||
                    file.size !== v.size ||
                    (await fileChecksum(file, () => {})) !== v.checksum
                  )
                    throw new Error(
                      "Select the original file with the same name, size and checksum to resume this version.",
                    );
                  setProgress("Recovering existing upload reservation…");
                  if (v.artifact_state === "PENDING")
                    await transfer(v.id, "upload", file);
                  await api(`${path}/versions/${v.id}/finalize`, "POST", {});
                  await load(0);
                  setOffset(0);
                  reservation.complete(v.id);
                  setProgress(
                    "Recovered existing version. Review version history for validation status.",
                  );
                })
              }
            >
              Resume upload version {v.sequence}
            </button>
          )}

          {v.state === "FAILED" && (
            <Notice>{String(v.result.message ?? "Validation failed")}</Notice>
          )}
          {v.state === "COMMITTED" && (
            <button
              disabled={task.busy}
              onClick={() =>
                void task.run(async () =>
                  setPreview(
                    await api(`${path}/versions/${v.id}/preview?limit=100`),
                  ),
                )
              }
            >
              Inspect schema and preview version {v.sequence}
            </button>
          )}
          {v.artifact_state === "COMMITTED" && (
            <button
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  const response = await transfer(v.id, "download");
                  const url = URL.createObjectURL(await response.blob());
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = v.filename;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              Download version {v.sequence}
            </button>
          )}
          {writable && v.state === "PENDING" && (
            <button
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  await api(`${path}/versions/${v.id}/finalize`, "POST", {});
                  await load();
                })
              }
            >
              Retry finalization {v.sequence}
            </button>
          )}
        </article>
      ))}
      <button
        disabled={!offset || task.busy}
        onClick={() =>
          void task.run(async () => {
            const n = offset - 50;
            await load(n);
            setOffset(n);
          })
        }
      >
        Previous versions
      </button>
      <button
        disabled={versions.length < 50 || offset >= 10000 || task.busy}
        onClick={() =>
          void task.run(async () => {
            const n = offset + 50;
            await load(n);
            setOffset(n);
          })
        }
      >
        More versions
      </button>
      {preview && (
        <section aria-label="Dataset preview">
          <p>
            {preview.row_count} rows; showing first {preview.rows.length}
          </p>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  {preview.columns.map((c, i) => (
                    <th key={i}>
                      {String(c.name)} · {String(c.logical_type)} ·{" "}
                      {c.nullable ? "nullable" : "no observed nulls"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>
                        {cell === null
                          ? "null"
                          : typeof cell === "object"
                            ? JSON.stringify(cell)
                            : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {writable && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void task
              .run(async () => {
                if (!file || file.size > 1024 ** 3)
                  throw new Error(
                    "File limit is 1 GiB (administrator limits may be lower)",
                  );
                setProgress("Computing checksum…");
                const checksum = await fileChecksum(file, (percent) =>
                  setProgress(`Computing checksum: ${percent}%`),
                );
                setProgress("Reserving upload version…");
                const v = await reservation.reserve<Version>(api, path, file, {
                  checksum,
                  format,
                });
                setProgress("Uploading bytes…");
                if (v.artifact_state === "PENDING")
                  await transfer(v.id, "upload", file);
                setProgress("Verifying bytes and validating all records…");
                const committed = await api<Version>(
                  `${path}/versions/${v.id}/finalize`,
                  "POST",
                  {},
                );
                if (committed.state === "PENDING") {
                  const job = await api<
                    components["schemas"]["ExecutionJobView"]
                  >(`${path}/versions/${v.id}/validate`, "POST", {});
                  setValidationJobs((previous) => ({
                    ...previous,
                    [v.id]: job,
                  }));
                }
                setProgress(
                  committed.state === "COMMITTED"
                    ? "Committed validated dataset version"
                    : committed.state === "PENDING"
                      ? "Validation queued; refresh history for status"
                      : "Validation failed; inspect version errors",
                );
                await load(0);
                setOffset(0);
                reservation.complete();
              })
              .catch(() =>
                setProgress(
                  "Upload outcome uncertain. Retry with the same file to recover the existing reservation, or load version history. Closing does not delete server data.",
                ),
              );
          }}
        >
          <Field label="Dataset format">
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              {["csv", "json", "ndjson", "parquet"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Field>
          <Field label="Dataset file (up to 1 GiB)">
            <input
              type="file"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
          <button disabled={task.busy || !file}>Upload new version</button>
        </form>
      )}
    </details>
  );
}
