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
import {
  Applications,
  Home,
  Settings,
  StudioSidebar,
} from "../features/studio/views";
import { useStudio, type State, type Studio } from "../features/studio/state";
import type { Client } from "../lib/api";
const state: State = {
  revision: 2,
  preferences: {
    theme: "dark",
    landing: "home",
    recent_app_count: 4,
    history_enabled: true,
    collapsed: [],
  },
  apps: [
    {
      id: "manager",
      name: "Ontology Manager",
      description: "Author schemas",
      icon: "◇",
      category: "Ontology",
      launch_target: "manager",
      required_context: "ontology",
      permission: "schema:read",
      available: true,
    },
    {
      id: "datasets",
      name: "Datasets",
      description: "Inspect datasets",
      icon: "▤",
      category: "Data",
      launch_target: "files",
      required_context: "tenant",
      permission: "project:read",
      available: true,
    },
  ],
  favorites: [
    { kind: "app", id: "datasets", name: "Datasets" },
    { kind: "resource", id: "r", name: "Machines", path: "Factory / Data" },
  ],
  recent: [{ kind: "app", id: "datasets", name: "Datasets" }],
};
const mock = (): Studio => ({
  state: structuredClone(state),
  busy: false,
  error: "",
  refresh: vi.fn(),
  launch: vi.fn(),
  favorite: vi.fn(),
  save: vi.fn(),
  reorder: vi.fn(),
  clear: vi.fn(),
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("shows library categories, filters and context requirements without an ontology", () => {
  const studio = mock(),
    launch = vi.fn();
  render(
    <Applications
      studio={studio}
      launch={launch}
      ontology=""
      active={false}
      go={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Launch Ontology Manager" }),
  ).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Launch Datasets" }));
  expect(launch).toHaveBeenCalledWith({ kind: "app", id: "datasets" });
  fireEvent.click(screen.getByRole("button", { name: "Unpin Datasets" }));
  expect(studio.favorite).toHaveBeenCalledWith(
    { kind: "app", id: "datasets" },
    false,
  );
  fireEvent.change(screen.getByLabelText("Filter applications"), {
    target: { value: "nothing" },
  });
  expect(screen.getByText("No matching apps.")).toBeTruthy();
});
it("keeps Home and Settings independent of ontology context", () => {
  const studio = mock();
  const view = render(
    <Home studio={studio} launch={vi.fn()} go={vi.fn()} can={() => true} />,
  );
  expect(screen.getByText("Factory / Data")).toBeTruthy();
  view.rerender(<Settings studio={studio} />);
  fireEvent.change(screen.getByLabelText("Recent app count"), {
    target: { value: "3" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  expect(studio.save).toHaveBeenCalledWith(
    expect.objectContaining({ recent_app_count: 3 }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Clear recent history" }));
  expect(studio.clear).toHaveBeenCalled();
});
it("reorders favorites with named keyboard-operable controls and persists collapse", () => {
  const studio = mock();
  studio.state!.favorites.push({
    kind: "app",
    id: "projects",
    name: "Projects",
  });
  render(
    <StudioSidebar studio={studio} tab="home" launch={vi.fn()} go={vi.fn()} />,
  );
  expect(
    screen.getByText("Search · coming later").getAttribute("aria-disabled"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Move Projects up" }));
  expect(studio.reorder).toHaveBeenCalledWith([
    { kind: "app", id: "projects", name: "Projects" },
    state.favorites[1],
    state.favorites[0],
  ]);
  fireEvent.click(screen.getByRole("button", { name: "▾ Favorite resources" }));
  expect(studio.save).toHaveBeenCalledWith(
    expect.objectContaining({ collapsed: ["resources"] }),
  );
});
it("hides previous tenant metadata immediately and ignores late reads", async () => {
  let old!: (value: State) => void;
  const api = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          old = resolve;
        }),
    )
    .mockResolvedValue({ ...state, favorites: [] }) as unknown as Client;
  function Probe({ scope }: { scope: string }) {
    const studio = useStudio(api, scope, true);
    return (
      <p>{studio.state?.favorites.map((x) => x.name).join(",") ?? "loading"}</p>
    );
  }
  const view = render(<Probe scope="tenant:a" />);
  view.rerender(<Probe scope="tenant:b" />);
  await waitFor(() => expect(screen.queryByText("loading")).toBeNull());
  await act(async () => {
    old(state);
  });
  expect(screen.queryByText(/Machines/)).toBeNull();
});
it("does not record history during background preference loads", async () => {
  const api = vi.fn().mockResolvedValue(state) as unknown as Client;
  let studio!: Studio;
  function Probe() {
    studio = useStudio(api, "tenant:a", true);
    return <p>{studio.state ? "ready" : "loading"}</p>;
  }
  const view = render(<Probe />);
  await screen.findByText("ready");
  view.rerender(<Probe />);
  expect(api).toHaveBeenCalledTimes(1);
  await act(async () => {
    await studio.clear();
  });
  expect(api).toHaveBeenCalledWith(
    "/api/v1/studio/recent",
    "DELETE",
    undefined,
  );
});
it("drops loaded metadata on logout or identity change", async () => {
  const api = vi.fn().mockResolvedValue(state) as unknown as Client;
  function Probe({ enabled, scope }: { enabled: boolean; scope: string }) {
    const studio = useStudio(api, scope, enabled);
    return (
      <p>{studio.state?.favorites.map((x) => x.name).join(",") ?? "empty"}</p>
    );
  }
  const view = render(<Probe enabled scope="a" />);
  await screen.findByText("Datasets,Machines");
  view.rerender(<Probe enabled={false} scope="a" />);
  expect(screen.queryByText("Datasets,Machines")).toBeNull();
  view.rerender(<Probe enabled={false} scope="b" />);
  expect(screen.getByText("empty")).toBeTruthy();
});

it("does not complete a launch after the active tenant changes", async () => {
  let complete!: (value: unknown) => void;
  const api = vi.fn().mockImplementation((path: string) =>
    path.endsWith("/open")
      ? new Promise((resolve) => {
          complete = resolve;
        })
      : Promise.resolve(state),
  ) as unknown as Client;
  let studio!: Studio;
  function Probe({ scope }: { scope: string }) {
    studio = useStudio(api, scope, true);
    return <p>{studio.state ? "ready" : "loading"}</p>;
  }
  const view = render(<Probe scope="a" />);
  await screen.findByText("ready");
  let launch!: Promise<string | undefined>;
  act(() => {
    launch = studio.launch({ kind: "app", id: "datasets" });
  });
  view.rerender(<Probe scope="b" />);
  await act(async () => {
    complete({
      target: "/?workspace=files",
      item: { kind: "app", id: "datasets", name: "Datasets" },
    });
  });
  expect(await launch).toBeUndefined();
});
