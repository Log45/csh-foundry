import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
import type { Navigation } from "./navigation";
export type FileEntry = components["schemas"]["FileEntry"];
export type BrowsePage = components["schemas"]["BrowsePage"];
export function browseFiles(api: Client, state: Navigation) {
  const params = new URLSearchParams({ limit: "50" });
  for (const key of [
    "scope",
    "project_id",
    "folder_id",
    "search",
    "resource_type",
    "sort",
    "direction",
    "offset",
  ] as const) {
    if (state[key]) params.set(key, state[key]);
  }
  return api<BrowsePage>(`/api/v1/files/browse?${params}`);
}
export function writable(
  entry: FileEntry,
  can: (permission: string) => boolean,
) {
  return (
    entry.project?.id === entry.project_id &&
    entry.project.state === "ACTIVE" &&
    ["owner", "editor"].includes(entry.project.role) &&
    can("project:write")
  );
}
