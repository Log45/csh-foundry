"use client";
import { CreateApplicationPanel } from "../applications";
import { CreateArtifactPanel } from "../artifacts";
import { CreateDatasetPanel } from "../datasets";
import { CreatePipelinePanel } from "../pipelines";
import { CreateMappingPanel } from "../mappings";
import { CreateGovernedPanel } from "../governed-processing";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import type { ResourceKind } from "./creation-registry";
export type Resource = components["schemas"]["ResourceView"];
export function CreationForm({
  kind,
  ...props
}: {
  kind: ResourceKind;
  api: Client;
  project: string;
  folder: string | null;
  reload: () => void;
  onCreated?: (resource: Resource) => void;
}) {
  switch (kind) {
    case "artifact":
      return <CreateArtifactPanel {...props} />;
    case "dataset":
      return <CreateDatasetPanel {...props} />;
    case "pipeline":
      return <CreatePipelinePanel {...props} />;
    case "application":
      return <CreateApplicationPanel {...props} />;
    case "mapping":
      return <CreateMappingPanel {...props} />;
    default:
      return (
        <CreateGovernedPanel
          {...props}
          initialFamily={
            kind === "media-set"
              ? "media-sets"
              : kind === "function"
                ? "functions"
                : "automations"
          }
        />
      );
  }
}
