"use client";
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
  return (
    <>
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
          writable={writable}
        />
      ) : r.resource_type === "MAPPING" ? (
        <MappingPanel api={api} mapping={r.id} writable={writable} />
      ) : r.resource_type === "APPLICATION" ? (
        <ApplicationPanel
          application={r.id}
          project={r.project_id}
          writable={writable}
        />
      ) : r.resource_type === "PIPELINE" ? (
        <PipelinePanel
          api={api}
          project={r.project_id}
          pipeline={r.id}
          writable={writable}
        />
      ) : r.resource_type === "DATASET" ? (
        <DatasetPanel api={api} dataset={r.id} writable={writable} />
      ) : r.resource_type === "ARTIFACT" ? (
        <ArtifactPanel api={api} artifact={r.id} writable={writable} />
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
