import type { components } from "@/lib/api-schema";
export type CreationKind =
  | "project"
  | "folder"
  | "artifact"
  | "dataset"
  | "pipeline"
  | "application"
  | "mapping"
  | "media-set"
  | "function"
  | "automation";
export type ResourceKind = Exclude<CreationKind, "project" | "folder">;
type ResourceType = components["schemas"]["ResourceView"]["resource_type"];
type Registration = {
  kind: CreationKind;
  label: string;
  description: string;
  category: "Organization" | "Data" | "Build";
  locations: readonly ("root" | "location")[];
  permissions: readonly string[];
  context: "none" | "destination";
  form: CreationKind;
  destination: "none" | "required";
  result: "project" | "folder" | ResourceType;
  open: "files" | "editor";
};
export const creationRegistry = [
  {
    kind: "project",
    label: "New Project",
    description: "Create a governed workspace.",
    category: "Organization",
    locations: ["root"],
    permissions: ["project:read", "project:create", "project:manage"],
    context: "none",
    form: "project",
    destination: "none",
    result: "project",
    open: "files",
  },
  {
    kind: "folder",
    label: "New folder",
    description: "Organize this Project.",
    category: "Organization",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "folder",
    destination: "required",
    result: "folder",
    open: "files",
  },
  {
    kind: "artifact",
    label: "Upload file",
    description: "Create an artifact, then upload an immutable file version.",
    category: "Data",
    locations: ["root", "location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "artifact",
    destination: "required",
    result: "ARTIFACT",
    open: "editor",
  },
  {
    kind: "dataset",
    label: "Dataset",
    description:
      "Create a tabular dataset; upload CSV, JSON, NDJSON or Parquet and validate it in the editor.",
    category: "Data",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "dataset",
    destination: "required",
    result: "DATASET",
    open: "editor",
  },
  {
    kind: "pipeline",
    label: "Pipeline",
    description:
      "Create a pipeline and author its graph. Creation does not execute it.",
    category: "Build",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "pipeline",
    destination: "required",
    result: "PIPELINE",
    open: "editor",
  },
  {
    kind: "application",
    label: "Application",
    description:
      "Create an application for the existing visual editor. Publish and run are separate actions.",
    category: "Build",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "application",
    destination: "required",
    result: "APPLICATION",
    open: "editor",
  },
  {
    kind: "mapping",
    label: "Mapping",
    description:
      "Create a mapping draft. Publishing requires an authorized active published ontology version; execution requires validated dataset input.",
    category: "Build",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "mapping",
    destination: "required",
    result: "MAPPING",
    open: "editor",
  },
  {
    kind: "media-set",
    label: "Media set",
    description:
      "Create a media set. Attachments require committed artifact versions.",
    category: "Data",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "media-set",
    destination: "required",
    result: "MEDIA_SET",
    open: "editor",
  },
  {
    kind: "function",
    label: "Supported function",
    description:
      "Create a function draft. Only the existing trusted implementations and typed schemas are supported.",
    category: "Build",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "function",
    destination: "required",
    result: "FUNCTION",
    open: "editor",
  },
  {
    kind: "automation",
    label: "Automation",
    description:
      "Create an inactive automation draft. Activation requires an authorized published function, valid inputs and a supported trigger.",
    category: "Build",
    locations: ["location"],
    permissions: ["project:read", "project:write"],
    context: "destination",
    form: "automation",
    destination: "required",
    result: "AUTOMATION",
    open: "editor",
  },
] as const satisfies readonly Registration[];
export function creationOptions(
  location: "root" | "location",
  can: (permission: string) => boolean,
) {
  return creationRegistry.filter(
    (entry) =>
      (entry.locations as readonly string[]).includes(location) &&
      entry.permissions.every(can),
  );
}
