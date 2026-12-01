"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { APIError, type Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import { Field, Notice } from "@/components/ui";
import { ArtifactPanel } from "../artifacts";
import { DatasetPanel } from "../datasets";
import { CreationForm, type Resource } from "./creation-forms";
import {
  creationOptions,
  creationRegistry,
  type CreationKind,
} from "./creation-registry";
import {
  DestinationPicker,
  revalidateDestination,
  type Destination,
} from "./destination";
import { useCreationTask } from "./creation-task";
export type CreationResult =
  | { kind: "resource"; resource: Resource }
  | { kind: "project"; project: components["schemas"]["ProjectView"] }
  | {
      kind: "folder";
      folder: components["schemas"]["FolderView"];
      project: string;
    };

export function OrganizationForm({
  kind,
  api,
  destination,
  created,
}: {
  kind: "project" | "folder";
  api: Client;
  destination?: Destination;
  created: (result: CreationResult) => void;
}) {
  const [name, setName] = useState("");
  const task = useCreationTask();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void task.run(async () => {
          if (kind === "project") {
            const project = await api<components["schemas"]["ProjectView"]>(
              "/api/v1/projects",
              "POST",
              { name },
            );
            created({ kind, project });
          } else if (destination) {
            const folder = await api<components["schemas"]["FolderView"]>(
              `/api/v1/projects/${destination.project.id}/folders`,
              "POST",
              { name, parent_id: destination.folder?.id ?? null },
            );
            created({ kind, folder, project: destination.project.id });
          }
        });
      }}
    >
      <Field
        label={kind === "project" ? "New Project name" : "New folder name"}
      >
        <input
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {task.error && <Notice>{task.error}</Notice>}
      <button disabled={task.busy}>
        Create {kind === "project" ? "Project" : "folder"}
      </button>
    </form>
  );
}

export function FilesCreation({
  api,
  can,
  current,
  completed,
}: {
  api: Client;
  can: (p: string) => boolean;
  current?: Destination;
  completed: (result: CreationResult, open: boolean) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [kind, setKind] = useState<CreationKind>();
  const [destination, setDestination] = useState<Destination>();
  const [picking, setPicking] = useState(false);
  const [result, setResult] = useState<CreationResult>();
  const [busy, setBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const [openAfter, setOpenAfter] = useState(false);
  const active = useRef(false);
  const blocked = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const options = creationOptions(current ? "location" : "root", can);
  const registration = creationRegistry.find((entry) => entry.kind === kind);
  useEffect(() => {
    if (kind) dialog.current?.showModal();
  }, [kind]);
  useEffect(() => {
    if (menu)
      menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [menu]);
  function close(reveal = true) {
    if (active.current || uploadBusy) return;
    dialog.current?.close();
    setKind(undefined);
    setResult(undefined);
    setMessage("");
    setUncertain(false);
    blocked.current = false;
    setDestination(undefined);
    trigger.current?.focus();
    if (reveal && result) completed(result, false);
  }
  function begin(next: CreationKind) {
    setMenu(false);
    setKind(next);
    setDestination(current);
    setOpenAfter(false);
    setPicking(false);
    setResult(undefined);
    setMessage("");
    blocked.current = false;
    setUncertain(false);
  }
  // Wrap the existing panels, preserving their validation and domain endpoints.
  const governedApi: Client = useMemo(
    () =>
      async <T,>(path: string, method = "GET", body?: unknown): Promise<T> => {
        if (method !== "POST") return api<T>(path, method, body);
        if (active.current || blocked.current)
          throw new Error(
            "Review the existing operation before submitting again.",
          );
        active.current = true;
        setBusy(true);
        setMessage("Checking destination…");
        let sent = false;
        try {
          if (destination && kind !== "project")
            await revalidateDestination(api, destination);
          setMessage("Creating resource…");
          sent = true;
          const value = await api<T>(path, method, {
            ...(body as object),
            ...(destination?.folder && kind !== "project"
              ? { expected_folder_revision: destination.folder.revision }
              : {}),
          });
          if (alive.current) setMessage("Created successfully.");
          return value;
        } catch (error) {
          if (sent && (!(error instanceof APIError) || error.status >= 500)) {
            blocked.current = true;
            if (alive.current) setUncertain(true);
          }
          if (alive.current) setMessage("Creation could not be confirmed.");
          if (!sent && !(error instanceof APIError))
            throw new APIError(
              409,
              error instanceof Error
                ? error.message
                : "Destination check failed",
            );
          throw error;
        } finally {
          active.current = false;
          if (alive.current) setBusy(false);
        }
      },
    [api, destination, kind],
  );
  function created(value: CreationResult) {
    if (!alive.current) return;
    setResult(value);
    if (value.kind !== "resource") {
      close(false);
      completed(value, false);
    } else if (openAfter && kind !== "artifact" && kind !== "dataset") {
      close(false);
      completed(value, true);
    }
  }
  function finish(open: boolean) {
    if (!result) return;
    close(false);
    completed(result, open);
  }
  if (!options.length) return null;
  return (
    <div className="files-creation">
      <button
        ref={trigger}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      >
        New
      </button>
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="New resource"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false);
          }}
          onKeyDown={(e) => {
            const buttons = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
            );
            const i = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              buttons[
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? buttons.length - 1
                    : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                      buttons.length
              ]?.focus();
            }
            if (e.key === "Escape") {
              setMenu(false);
              trigger.current?.focus();
            }
          }}
        >
          {options.map((entry) => (
            <button
              role="menuitem"
              key={entry.kind}
              onClick={() => begin(entry.kind)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      )}
      {kind && (
        <dialog
          ref={dialog}
          className="creation-dialog"
          aria-labelledby="creation-title"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <h2 id="creation-title">{registration?.label}</h2>
          <p>{registration?.description}</p>
          <button disabled={busy || uploadBusy} onClick={() => close()}>
            Close creation
          </button>
          <p>
            Closing keeps any created resources and pending uploads. It does not
            delete server data.
          </p>
          <p role="status" aria-live="polite">
            {message}
          </p>
          {uncertain && (
            <Notice>
              The server may have completed creation. Close and refresh this
              Files location to inspect existing resources before starting
              again. Automatic retry is disabled to avoid duplicates.
            </Notice>
          )}
          {kind !== "project" && !destination ? (
            <DestinationPicker
              api={api}
              choose={setDestination}
              createProject={
                can("project:create") && can("project:manage")
                  ? () => begin("project")
                  : undefined
              }
            />
          ) : (
            <>
              {destination && kind !== "project" && (
                <p>
                  Destination: {destination.project.name}
                  {destination.folder
                    ? ` / ${destination.folder.name}`
                    : " / Project root"}
                </p>
              )}
              {!result && destination && kind !== "project" && (
                <>
                  <button
                    disabled={busy || uncertain}
                    onClick={() => setPicking(!picking)}
                  >
                    Review destination
                  </button>
                  {picking && (
                    <DestinationPicker
                      api={api}
                      choose={(value) => {
                        setDestination(value);
                        setPicking(false);
                      }}
                    />
                  )}
                </>
              )}
              {!result && (
                <fieldset
                  disabled={busy || uncertain || picking}
                  aria-busy={busy}
                >
                  {kind === "project" || kind === "folder" ? (
                    <OrganizationForm
                      kind={kind}
                      api={governedApi}
                      destination={destination}
                      created={created}
                    />
                  ) : (
                    <>
                      {kind !== "artifact" && kind !== "dataset" && (
                        <Field label="Open editor after creation">
                          <input
                            type="checkbox"
                            checked={openAfter}
                            onChange={(e) => setOpenAfter(e.target.checked)}
                          />
                        </Field>
                      )}
                      <CreationForm
                        key={kind}
                        kind={kind}
                        api={governedApi}
                        project={destination!.project.id}
                        folder={destination!.folder?.id ?? null}
                        reload={() => {}}
                        onCreated={(resource) =>
                          created({ kind: "resource", resource })
                        }
                      />
                    </>
                  )}
                </fieldset>
              )}
              {result?.kind === "resource" && (
                <section aria-label="Created resource">
                  <h3>{result.resource.name}</h3>
                  <p>Resource created. Stable ID: {result.resource.id}</p>
                  {kind === "artifact" && (
                    <ArtifactPanel
                      api={api}
                      artifact={result.resource.id}
                      writable
                      expanded
                      onBusyChange={setUploadBusy}
                    />
                  )}
                  {kind === "dataset" && (
                    <DatasetPanel
                      api={api}
                      dataset={result.resource.id}
                      writable
                      expanded
                      onBusyChange={setUploadBusy}
                    />
                  )}
                  <button disabled={uploadBusy} onClick={() => finish(false)}>
                    Done — reveal in Files
                  </button>
                  <button disabled={uploadBusy} onClick={() => finish(true)}>
                    Open editor
                  </button>
                </section>
              )}
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
