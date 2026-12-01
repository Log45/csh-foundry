// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Files } from "../features/files/browser";
import { ResourceOpener } from "../features/files/resource-opener";
import type { BrowsePage, FileEntry } from "../features/files/data";
import type { BrowserSession, Client } from "../lib/api";
vi.mock("../features/datasets", () => ({
  DatasetPanel: () => <p>Dataset editor mounted</p>,
  CreateDatasetPanel: () => <p>Create dataset</p>,
}));
vi.mock("../features/pipelines", () => ({
  PipelinePanel: () => <p>Pipeline editor mounted</p>,
  CreatePipelinePanel: () => null,
}));
vi.mock("../features/mappings", () => ({
  MappingPanel: () => <p>Mapping editor mounted</p>,
  CreateMappingPanel: () => null,
}));
vi.mock("../features/artifacts", () => ({
  ArtifactPanel: () => <p>Artifact editor mounted</p>,
  CreateArtifactPanel: () => null,
}));
vi.mock("../features/applications", () => ({
  ApplicationPanel: () => <p>Application editor mounted</p>,
  CreateApplicationPanel: () => null,
}));
vi.mock("../features/governed-processing", () => ({
  GovernedPanel: ({ family }: { family: string }) => (
    <p>{family} editor mounted</p>
  ),
  CreateGovernedPanel: () => null,
}));
const project = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Manufacturing",
  state: "ACTIVE",
  role: "viewer",
  revision: 1,
  description: "",
} as NonNullable<FileEntry["project"]>;
const entry: FileEntry = {
  kind: "resource",
  id: "00000000-0000-0000-0000-000000000002",
  name: "Machines",
  project_id: project.id,
  parent_id: null,
  resource_type: "DATASET",
  updated_at: null,
  updated_by: null,
  location: [{ kind: "project", id: project.id, name: project.name }],
  project,
  resource: {
    id: "00000000-0000-0000-0000-000000000002",
    name: "Machines",
    project_id: project.id,
    resource_type: "DATASET",
    folder_id: null,
    description: "Machine catalog",
    revision: 1,
  } as FileEntry["resource"],
};
const page: BrowsePage = {
  entries: [entry],
  breadcrumbs: [],
  project: null,
  has_more: false,
  next_offset: null,
};
const session = {
  csrf: "c",
  tenant: "t",
  me: null,
  tenants: [],
  expires: 0,
} as BrowserSession;
function mount(api: Client, scope = "one") {
  return (
    <Files
      key={scope}
      api={api}
      can={() => true}
      session={session}
      open={() => {}}
      manage={() => {}}
    />
  );
}
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});
it("selects metadata without mounting an editor, opens explicitly, and hides writes for viewers", async () => {
  const api = vi.fn().mockResolvedValue(page);
  render(mount(api));
  await screen.findByRole("button", { name: "Open Machines" });
  expect(screen.queryByText("Dataset editor mounted")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Machines" }));
  expect(
    screen.getByRole("complementary", { name: "File details" }),
  ).toBeTruthy();
  expect(screen.queryByText("Rename, move or archive")).toBeNull();
  expect(screen.queryByText("Dataset editor mounted")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open selected" }));
  expect(await screen.findByText("Dataset editor mounted")).toBeTruthy();
  expect(window.location.search).toContain("files_opened=");
});
it("restores URL scope on popstate, applies search and sort before paging, and clears selection", async () => {
  const api = vi
    .fn()
    .mockResolvedValue({ ...page, has_more: true, next_offset: 50 });
  render(mount(api));
  await screen.findByRole("button", { name: "Open Machines" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Machines" }));
  fireEvent.change(screen.getByLabelText("Search accessible files"), {
    target: { value: "needle" },
  });
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain("search=needle"),
  );
  expect(
    screen.queryByRole("complementary", { name: "File details" }),
  ).toBeNull();
  fireEvent.change(screen.getByLabelText("Sort by"), {
    target: { value: "modified" },
  });
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain("sort=modified"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain("offset=50"),
  );
  await act(async () => {
    window.history.replaceState(
      null,
      "",
      `/?workspace=files&files_scope=project&files_project_id=${project.id}`,
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain(
      `scope=project&project_id=${project.id}`,
    ),
  );
  expect(api.mock.calls.at(-1)?.[0]).not.toContain("offset=50");
});
it("ignores stale reads after a scope and session change", async () => {
  let resolve!: (p: BrowsePage) => void;
  const oldApi = vi.fn(
    () =>
      new Promise<BrowsePage>((r) => {
        resolve = r;
      }),
  );
  const { rerender } = render(mount(oldApi as Client));
  const newApi = vi.fn().mockResolvedValue({ ...page, entries: [] });
  rerender(mount(newApi, "two"));
  await screen.findByText("This location is empty");
  await act(async () => resolve(page));
  expect(screen.queryByRole("button", { name: "Open Machines" })).toBeNull();
});
it("keeps a failed read distinct from an empty location and allows retry", async () => {
  const api = vi
    .fn()
    .mockRejectedValueOnce(new Error("forbidden"))
    .mockResolvedValue({ ...page, entries: [] });
  render(mount(api));
  await screen.findByRole("alert");
  expect(screen.queryByText("This location is empty")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("This location is empty");
});
it.each([
  ["DATASET", "Dataset"],
  ["PIPELINE", "Pipeline"],
  ["MAPPING", "Mapping"],
  ["ARTIFACT", "Artifact"],
  ["APPLICATION", "Application"],
  ["MEDIA_SET", "media-sets"],
  ["FUNCTION", "functions"],
  ["AUTOMATION", "automations"],
])("dispatches %s to its existing editor", (type, label) => {
  render(
    <ResourceOpener
      api={vi.fn() as Client}
      resource={
        { ...entry.resource!, resource_type: type } as NonNullable<
          FileEntry["resource"]
        >
      }
      writable={false}
      open={() => {}}
    />,
  );
  expect(screen.getByText(`${label} editor mounted`)).toBeTruthy();
});
it.each([
  "ONTOLOGY_OBJECT_TYPE",
  "ONTOLOGY_LINK_TYPE",
  "ONTOLOGY_ACTION",
  "ONTOLOGY_VERSION",
])("opens registered %s in Manager", (type) => {
  const open = vi.fn();
  render(
    <ResourceOpener
      api={vi.fn() as Client}
      resource={
        {
          ...entry.resource!,
          ontology_id: "m",
          resource_type: type,
        } as NonNullable<FileEntry["resource"]>
      }
      writable={false}
      open={open}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Open ontology in Manager" }),
  );
  expect(open).toHaveBeenCalledWith("m");
});

it("restores a copied folder and editor link without first reading all files", async () => {
  window.history.replaceState(
    null,
    "",
    `/?workspace=files&files_scope=folder&files_project_id=${project.id}&files_folder_id=00000000-0000-0000-0000-000000000003&files_selected=${entry.id}&files_opened=${entry.id}`,
  );
  const api = vi.fn().mockResolvedValue(page);
  render(mount(api));
  await screen.findByText("Dataset editor mounted");
  expect(
    screen.getByRole("complementary", { name: "File details" }),
  ).toBeTruthy();
  expect(api.mock.calls.every(([path]) => path.includes("scope=folder"))).toBe(
    true,
  );
});

it("reopens a stable resource ID outside the current listing page", async () => {
  window.history.replaceState(
    null,
    "",
    `/?workspace=files&files_opened=${entry.id}`,
  );
  const api = vi
    .fn()
    .mockImplementation(async (path: string) =>
      path.startsWith("/api/v1/studio/resources/")
        ? entry
        : { ...page, entries: [] },
    );
  render(mount(api));
  expect(await screen.findByText("Dataset editor mounted")).toBeTruthy();
  expect(api).toHaveBeenCalledWith(`/api/v1/studio/resources/${entry.id}`);
});

it("keeps creation input through focus refresh and removes it after read authority is revoked", async () => {
  window.history.replaceState(
    null,
    "",
    `/?workspace=files&files_scope=project&files_project_id=${project.id}`,
  );
  let resolve!: (value: BrowsePage) => void;
  const writablePage = {
    ...page,
    project: { ...project, role: "editor" as const },
  };
  const api = vi.fn().mockResolvedValue(writablePage);
  render(mount(api));
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  fireEvent.click(await screen.findByRole("button", { name: "New" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "New folder" }));
  fireEvent.change(screen.getByLabelText("New folder name"), {
    target: { value: "Keep this name" },
  });
  api.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(
    (screen.getByLabelText("New folder name") as HTMLInputElement).value,
  ).toBe("Keep this name");
  await act(async () => resolve(writablePage));
  expect(
    (screen.getByLabelText("New folder name") as HTMLInputElement).value,
  ).toBe("Keep this name");
  api.mockRejectedValue(new Error("revoked"));
  await act(async () => window.dispatchEvent(new Event("focus")));
  await screen.findByText(/Location unavailable or request failed/);
  expect(screen.queryByLabelText("New folder name")).toBeNull();
});
