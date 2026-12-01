"use client";
import { useEffect, useState } from "react";
export type Navigation = {
  scope: string;
  project_id: string;
  folder_id: string;
  search: string;
  resource_type: string;
  sort: string;
  direction: string;
  offset: string;
  selected: string;
  opened: string;
  view: string;
};
export const defaults: Navigation = {
  scope: "all",
  project_id: "",
  folder_id: "",
  search: "",
  resource_type: "",
  sort: "name",
  direction: "asc",
  offset: "0",
  selected: "",
  opened: "",
  view: "files",
};
export function readNavigation(): Navigation {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [
      key,
      params.get(`files_${key}`) ?? fallback,
    ]),
  ) as Navigation;
}
export function fileLink(state: Navigation) {
  const url = new URL(window.location.href);
  url.searchParams.set("workspace", "files");
  for (const [key, value] of Object.entries(state)) {
    if (value !== defaults[key as keyof Navigation])
      url.searchParams.set(`files_${key}`, value);
    else url.searchParams.delete(`files_${key}`);
  }
  return url;
}
export function useFilesNavigation() {
  const [state, set] = useState(defaults);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sync = () => set(readNavigation());
    sync();
    setReady(true);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  function navigate(patch: Partial<Navigation>, reset = true) {
    const next = {
      ...state,
      ...(reset ? { offset: "0", selected: "", opened: "" } : {}),
      ...patch,
    };
    window.history.pushState(window.history.state, "", fileLink(next));
    set(next);
  }
  return [state, navigate, ready] as const;
}

// The shared launcher deliberately uses aggregate Files. Creation keeps the
// current canonical owning location returned by that same validated launch.
export function creationLaunchTarget(
  launch: import("@/lib/api-schema").components["schemas"]["StudioLaunch"],
) {
  const resource = launch.item.resource;
  if (!resource || resource.id !== launch.item.id)
    throw new Error("Created resource is unavailable");
  const url = new URL(launch.target, window.location.origin);
  url.searchParams.set(
    "files_scope",
    resource.folder_id ? "folder" : "project",
  );
  url.searchParams.set("files_project_id", resource.project_id);
  if (resource.folder_id)
    url.searchParams.set("files_folder_id", resource.folder_id);
  else url.searchParams.delete("files_folder_id");
  for (const key of ["files_search", "files_resource_type", "files_offset"])
    url.searchParams.delete(key);
  return url.pathname + url.search;
}
