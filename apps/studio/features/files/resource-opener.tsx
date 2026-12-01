"use client";
import { useEffect, useRef, useState } from "react";
import { useStudioContext } from "../studio/state";
import { ApplicationPanel } from "../applications";
import { GovernedPanel } from "../governed-processing";
import { MappingPanel } from "../mappings";
import { PipelinePanel } from "../pipelines";
import { DatasetPanel } from "../datasets";
import { ArtifactPanel } from "../artifacts";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";

export function ResourceOpener({
  api,
  resource: r,
  writable,
  open,
}: {
  api: Client;
  resource: components["schemas"]["ResourceView"];
  writable: boolean;
  open: (ontology: string) => void;
}) {
  const studio = useStudioContext();
  const recorded = useRef("");
  const [mode, setMode] = useState(
    () =>
      new URLSearchParams(window.location.search).get("files_mode") ?? "edit",
  );
  useEffect(() => {
    if (!studio?.state || recorded.current === r.id) return;
    recorded.current = r.id;
    void studio.launch({ kind: "resource", id: r.id }, "view");
  }, [r.id, !!studio?.state]);
  const editable = writable && mode === "edit";
  function choose(next: string) {
    setMode(next);
    const url = new URL(window.location.href);
    url.searchParams.set("files_mode", next);
    window.history.pushState(window.history.state, "", url);
  }
  useEffect(() => {
    const sync = () =>
      setMode(
        new URLSearchParams(window.location.search).get("files_mode") ?? "edit",
      );
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return (
    <>
      <div className="row" aria-label="Resource open mode">
        <button aria-pressed={mode === "view"} onClick={() => choose("view")}>
          View
        </button>
        {writable && (
          <button aria-pressed={mode === "edit"} onClick={() => choose("edit")}>
            Edit
          </button>
        )}
        {r.resource_type === "APPLICATION" && studio && (
          <button
            onClick={async () => {
              const target = await studio.launch(
                { kind: "resource", id: r.id },
                "run",
              );
              if (target) window.location.assign(target);
            }}
          >
            Run published application
          </button>
        )}
      </div>
      {["MEDIA_SET", "FUNCTION", "AUTOMATION"].includes(r.resource_type) ? (
        <GovernedPanel
          key={r.id}
          api={api}
          resource={r.id}
          family={
            r.resource_type === "MEDIA_SET"
              ? "media-sets"
              : r.resource_type === "FUNCTION"
                ? "functions"
                : "automations"
          }
          writable={editable}
        />
      ) : r.resource_type === "MAPPING" ? (
        <MappingPanel api={api} mapping={r.id} writable={editable} />
      ) : r.resource_type === "APPLICATION" ? (
        <ApplicationPanel
          application={r.id}
          project={r.project_id}
          writable={editable}
        />
      ) : r.resource_type === "PIPELINE" ? (
        <PipelinePanel
          api={api}
          project={r.project_id}
          pipeline={r.id}
          writable={editable}
        />
      ) : r.resource_type === "DATASET" ? (
        <DatasetPanel api={api} dataset={r.id} writable={editable} />
      ) : r.resource_type === "ARTIFACT" ? (
        <ArtifactPanel api={api} artifact={r.id} writable={editable} />
      ) : r.resource_type.startsWith("ONTOLOGY_") ? (
        <button onClick={() => r.ontology_id && open(r.ontology_id)}>
          Open ontology in Manager
        </button>
      ) : (
        <p>No editor is registered for this resource type.</p>
      )}
    </>
  );
}
