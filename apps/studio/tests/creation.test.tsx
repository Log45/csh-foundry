// @vitest-environment jsdom
import React from "react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { APIError, type Client } from "../lib/api";
import { FilesCreation } from "../features/files/creation";
import {
  creationOptions,
  creationRegistry,
} from "../features/files/creation-registry";
import { CreationForm } from "../features/files/creation-forms";
import {
  DestinationPicker,
  revalidateDestination,
  type Destination,
} from "../features/files/destination";
import { useUploadReservation } from "../features/files/upload-reservation";
import { useTask } from "../components/ui";
const project = {
  id: "p",
  name: "Writable",
  state: "ACTIVE",
  role: "editor",
  revision: 1,
} as Destination["project"];
const folder = {
  id: "f",
  name: "Nested",
  state: "ACTIVE",
  revision: 3,
  project_id: "p",
  parent_id: null,
};
const destination: Destination = { project, folder };
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);
it("registers exactly the governed creation families, without app registrations or ontology ownership", () => {
  expect(new Set(creationRegistry.map((r) => r.kind)).size).toBe(10);
  expect(
    creationRegistry
      .filter((r) => r.open === "editor")
      .map((r) => r.result)
      .sort(),
  ).toEqual([
    "APPLICATION",
    "ARTIFACT",
    "AUTOMATION",
    "DATASET",
    "FUNCTION",
    "MAPPING",
    "MEDIA_SET",
    "PIPELINE",
  ]);
  expect(creationOptions("root", () => true).map((r) => r.kind)).toEqual([
    "project",
    "artifact",
  ]);
  expect(creationOptions("location", (p) => p !== "project:write")).toEqual([]);
});
it.each([
  ["artifact", "artifacts", "New artifact name", "Create artifact"],
  ["dataset", "datasets", "New dataset name", "Create dataset"],
  ["pipeline", "pipelines", "New pipeline name", "Create pipeline"],
  ["application", "applications", "Application name", "Create application"],
  ["mapping", "mappings", "New mapping name", "Create mapping"],
  [
    "media-set",
    "media-sets",
    "Processing resource name",
    "Create processing resource",
  ],
  [
    "function",
    "functions",
    "Processing resource name",
    "Create processing resource",
  ],
  [
    "automation",
    "automations",
    "Processing resource name",
    "Create processing resource",
  ],
] as const)(
  "uses the existing governed %s service and returns stable identity",
  async (kind, path, label, button) => {
    const resource = { id: "r", project_id: "p", folder_id: "f" };
    const api = vi.fn().mockResolvedValue(resource);
    const created = vi.fn();
    const { container } = render(
      <CreationForm
        kind={kind}
        api={api}
        project="p"
        folder="f"
        reload={() => {}}
        onCreated={created}
      />,
    );
    container.querySelectorAll("details").forEach((d) => {
      d.open = true;
    });
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: "New item" },
    });
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(created).toHaveBeenCalledWith(resource));
    expect(api).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/projects/p/${path}`,
      "POST",
      { name: "New item", folder_id: "f" },
    );
  },
);
it("pages past read-only Projects, requires an explicit destination and browses nested folders", async () => {
  const api = vi.fn(async (url: string) =>
    url.includes("offset=50")
      ? [project]
      : url.includes("/folders")
        ? [folder]
        : Array.from({ length: 50 }, (_, i) => ({
            ...project,
            id: String(i),
            name: `Read only ${i}`,
            role: "viewer",
          })),
  );
  const choose = vi.fn();
  render(<DestinationPicker api={api as Client} choose={choose} />);
  await screen.findByText(/No writable destinations/);
  expect(
    screen.queryByRole("button", { name: "Use this destination" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next destinations" }));
  fireEvent.click(await screen.findByRole("button", { name: "Writable" }));
  fireEvent.click(await screen.findByRole("button", { name: "Nested" }));
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain("parent_id=f"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Use this destination" }));
  expect(choose).toHaveBeenCalledWith(destination);
});
it.each(["viewer", "ARCHIVED", "moved", "revoked"])(
  "rejects a %s destination at submission",
  async (change) => {
    const api = vi.fn(async (path: string) => {
      if (change === "revoked") throw new APIError(404, "not_found");
      return path.endsWith("/p")
        ? {
            ...project,
            role: change === "viewer" ? "viewer" : "editor",
            state: change === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
          }
        : { ...folder, revision: 4 };
    });
    await expect(
      revalidateDestination(api as Client, destination),
    ).rejects.toThrow();
  },
);
it("preserves fields and destination after a correctable error and prevents duplicate submission", async () => {
  let resolve!: (value: unknown) => void;
  const api = vi.fn(async (path: string, method?: string) => {
    if (method === "POST")
      return new Promise((r) => {
        resolve = r;
      });
    return path.endsWith("/p") ? project : folder;
  });
  const completed = vi.fn();
  render(
    <FilesCreation
      api={api as Client}
      can={() => true}
      current={destination}
      completed={completed}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "New" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Pipeline" }));
  fireEvent.change(screen.getByLabelText("New pipeline name"), {
    target: { value: "Preserved" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create pipeline" }));
  fireEvent.click(screen.getByRole("button", { name: "Create pipeline" }));
  await waitFor(() =>
    expect(api.mock.calls.filter(([, m]) => m === "POST")).toHaveLength(1),
  );
  expect(api).toHaveBeenLastCalledWith("/api/v1/projects/p/pipelines", "POST", {
    name: "Preserved",
    folder_id: "f",
    expected_folder_revision: 3,
  });
  await act(async () =>
    resolve({ id: "r", name: "Preserved", project_id: "p", folder_id: "f" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open editor" }));
  expect(completed).toHaveBeenCalledWith(
    {
      kind: "resource",
      resource: { id: "r", name: "Preserved", project_id: "p", folder_id: "f" },
    },
    true,
  );
});
it("keeps correctable errors editable and blocks ambiguous creation replay", async () => {
  const api = vi.fn(async (path: string, method?: string) => {
    if (method === "POST") throw new APIError(422, "invalid_name");
    return path.endsWith("/p") ? project : folder;
  });
  render(
    <FilesCreation
      api={api as Client}
      can={() => true}
      current={destination}
      completed={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "New" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Pipeline" }));
  fireEvent.change(screen.getByLabelText("New pipeline name"), {
    target: { value: "Keep me" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create pipeline" }));
  await screen.findByText("invalid_name");
  expect(screen.getByLabelText("New pipeline name")).toHaveValue("Keep me");
  api.mockImplementation(async (path: string, method?: string) => {
    if (method === "POST") throw new TypeError("network");
    return path.endsWith("/p") ? project : folder;
  });
  fireEvent.click(screen.getByRole("button", { name: "Create pipeline" }));
  await screen.findByText(/Automatic retry is disabled/);
  expect(
    screen.getByRole("button", { name: "Create pipeline" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Close creation" }));
  expect(screen.getByRole("button", { name: "New" })).toHaveFocus();
});
it("supports menu keyboard movement and Escape focus restoration", () => {
  render(
    <FilesCreation
      api={vi.fn() as Client}
      can={() => true}
      completed={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "New" }));
  expect(screen.getByRole("menuitem", { name: "New Project" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu", { name: "New resource" }), {
    key: "ArrowDown",
  });
  expect(screen.getByRole("menuitem", { name: "Upload file" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  expect(screen.getByRole("button", { name: "New" })).toHaveFocus();
});
it("reuses the upload reservation after ambiguous responses and rejects replacing its bytes", async () => {
  const { result } = renderHook(useUploadReservation);
  const file = new File(["abc"], "file.txt");
  const api = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValue({ id: "version" });
  await expect(
    result.current.reserve(api, "/resource", file, { checksum: "sha" }),
  ).rejects.toThrow();
  await result.current.reserve(api, "/resource", file, { checksum: "sha" });
  expect(api.mock.calls[0]?.[2]).toEqual(api.mock.calls[1]?.[2]);
  await expect(
    result.current.reserve(api, "/resource", new File(["new"], "file.txt"), {
      checksum: "different",
    }),
  ).rejects.toThrow(/recovery/);
  expect(api).toHaveBeenCalledTimes(2);
});
it("locks useTask synchronously before React rerenders", async () => {
  const { result } = renderHook(useTask);
  const work = vi.fn(async () => {});
  await act(async () => {
    await Promise.all([result.current.run(work), result.current.run(work)]);
  });
  expect(work).toHaveBeenCalledTimes(1);
});

it("keeps the current canonical destination from validated launch after moves and clears old filters", async () => {
  const { creationLaunchTarget } = await import("../features/files/navigation");
  const target = creationLaunchTarget({
    target:
      "/?workspace=files&files_opened=r&files_selected=r&files_mode=edit&files_search=old&files_offset=500",
    item: {
      kind: "resource",
      id: "r",
      name: "Moved",
      resource: {
        id: "r",
        project_id: "new-project",
        folder_id: "new-folder",
      } as never,
    },
  });
  const params = new URL(target, "http://localhost").searchParams;
  expect(params.get("files_project_id")).toBe("new-project");
  expect(params.get("files_folder_id")).toBe("new-folder");
  expect(params.get("files_opened")).toBe("r");
  expect(params.get("files_mode")).toBe("edit");
  expect(params.has("files_search")).toBe(false);
  expect(params.has("files_offset")).toBe(false);
});
