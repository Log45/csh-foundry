// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Quicksearch, Search, useSearch } from "../features/studio/search";
import type { Client } from "../lib/api";
const item = {
  kind: "app",
  id: "datasets",
  name: "Datasets",
  description: "Tables",
  resource_type: "App",
  published: false,
};
const page = { results: [item], next_offset: null, has_more: false };
beforeEach(() => {
  window.history.replaceState(null, "", "/?workspace=search");
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("debounces, discards out-of-order responses and clears on session/policy changes", async () => {
  const pending: ((x: unknown) => void)[] = [];
  const api = vi.fn(
    () => new Promise((resolve) => pending.push(resolve)),
  ) as unknown as Client;
  function Harness({ scope, params }: { scope: string; params: string }) {
    const { page } = useSearch(api, scope, params);
    return <p>{page?.results[0]?.name ?? "Loading"}</p>;
  }
  const view = render(<Harness scope="tenant:user:policy1" params="q=old" />);
  await waitFor(() => expect(pending.length).toBe(1));
  view.rerender(<Harness scope="tenant:user:policy1" params="q=new" />);
  await waitFor(() => expect(pending.length).toBe(2));
  await act(async () => pending[1](page));
  expect(screen.getByText("Datasets")).toBeTruthy();
  await act(async () =>
    pending[0]({ ...page, results: [{ ...item, name: "Secret old result" }] }),
  );
  expect(screen.queryByText("Secret old result")).toBeNull();
  view.rerender(<Harness scope="other:user:policy2" params="q=new" />);
  expect(screen.queryByText("Datasets")).toBeNull();
  await waitFor(() => expect(pending.length).toBe(3));
  view.unmount();
  await act(async () => pending[2](page));
});
it("drops metadata on focus and supports retry after errors", async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue(page) as unknown as Client;
  const navigate = vi.fn();
  render(<Search api={api} scope="scope" ontology="" navigate={navigate} />);
  await screen.findByText("Datasets");
  fireEvent(window, new Event("focus"));
  expect(screen.queryByText("Datasets")).toBeNull();
  await screen.findByText(/Search unavailable/);
  fireEvent.click(screen.getByText("Retry search"));
  await screen.findByText("Datasets");
});
it("restores full Search URL state and browser history without recording use", async () => {
  window.history.replaceState(
    null,
    "",
    "/?workspace=search&search_q=turbine&search_kind=resource&search_resource_type=DATASET&search_offset=25",
  );
  const api = vi.fn().mockResolvedValue(page) as unknown as Client;
  const navigate = vi.fn((target: string) => {
    window.history.pushState(null, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  render(<Search api={api} scope="scope" ontology="" navigate={navigate} />);
  expect(
    (screen.getByLabelText("Search names and descriptions") as HTMLInputElement)
      .value,
  ).toBe("turbine");
  expect(
    (screen.getByLabelText("Resource type") as HTMLSelectElement).value,
  ).toBe("DATASET");
  await waitFor(() => expect(api).toHaveBeenCalled());
  expect(vi.mocked(api).mock.calls.every((call) => !call[1])).toBe(true);
  fireEvent.change(screen.getByLabelText("Search names and descriptions"), {
    target: { value: "新しい" },
  });
  fireEvent.click(screen.getByText("Search results"));
  expect(new URLSearchParams(window.location.search).get("search_q")).toBe(
    "新しい",
  );
  expect(new URLSearchParams(window.location.search).has("search_offset")).toBe(
    false,
  );
  act(() => {
    window.history.replaceState(null, "", "/?workspace=search&search_q=back");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(
    (screen.getByLabelText("Search names and descriptions") as HTMLInputElement)
      .value,
  ).toBe("back");
});
it("opens Quicksearch by shortcut, navigates results and restores focus on Escape", async () => {
  const api = vi.fn().mockResolvedValue(page) as unknown as Client;
  const navigate = vi.fn();
  render(
    <>
      <button>Trigger</button>
      <Quicksearch api={api} scope="scope" ontology="" navigate={navigate} />
    </>,
  );
  const trigger = screen.getByText("Trigger");
  trigger.focus();
  fireEvent.keyDown(window, { key: "j", ctrlKey: true });
  expect(document.activeElement).toBe(screen.getByRole("combobox"));
  await screen.findByText("Datasets");
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  expect(
    screen.getByRole("combobox").getAttribute("aria-activedescendant"),
  ).toBe("quick-result-0");
  fireEvent(
    screen.getByRole("dialog"),
    new Event("cancel", { cancelable: true }),
  );
  expect(document.activeElement).toBe(trigger);
  expect(vi.mocked(api).mock.calls.every((call) => !call[1])).toBe(true);
  fireEvent.keyDown(window, { key: "j", metaKey: true });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "東京" } });
  fireEvent.click(screen.getByText("View all search results"));
  expect(navigate).toHaveBeenCalledWith(
    "/?workspace=search&search_q=%E6%9D%B1%E4%BA%AC",
  );
});
it("rechecks opens through the governed launcher and reports unavailable items", async () => {
  const api = vi
    .fn()
    .mockImplementation((path: string) =>
      path.endsWith("/open")
        ? Promise.reject(new Error())
        : Promise.resolve(page),
    ) as unknown as Client;
  render(<Search api={api} scope="scope" ontology="" navigate={vi.fn()} />);
  fireEvent.click(await screen.findByText("Open Datasets"));
  await screen.findByText(/This result is unavailable/);
  expect(api).toHaveBeenCalledWith(
    "/api/v1/studio/search/open",
    "POST",
    expect.objectContaining({ kind: "app", id: "datasets", mode: "view" }),
  );
});

it("never reuses suggestions on reopen or when a query returns to its previous value", async () => {
  const pending: ((x: unknown) => void)[] = [];
  const api = vi.fn(
    () => new Promise((resolve) => pending.push(resolve)),
  ) as unknown as Client;
  function Harness({ params, enabled }: { params: string; enabled: boolean }) {
    const result = useSearch(api, "scope", params, enabled);
    return <p>{result.page?.results[0]?.name ?? "Loading"}</p>;
  }
  const view = render(<Harness params="q=A" enabled />);
  await waitFor(() => expect(pending.length).toBe(1));
  await act(async () => pending[0](page));
  expect(screen.getByText("Datasets")).toBeTruthy();
  view.rerender(<Harness params="q=B" enabled />);
  view.rerender(<Harness params="q=A" enabled />);
  expect(screen.queryByText("Datasets")).toBeNull();
  await waitFor(() => expect(pending.length).toBe(2));
  await act(async () => pending[1](page));
  view.rerender(<Harness params="q=A" enabled={false} />);
  view.rerender(<Harness params="q=A" enabled />);
  expect(screen.queryByText("Datasets")).toBeNull();
});

it("restores C2 scope and renders protected metadata as text with structured opening", async () => {
  window.history.replaceState(
    null,
    "",
    "/?workspace=search&search_kind=object&search_ontology_id=manufacturing&search_object_type_id=Factory&search_q=FAC%2Fa",
  );
  const object = {
    kind: "object",
    id: "FAC/a ?#東京",
    name: "<script>name</script>",
    description: "",
    resource_type: "Object",
    ontology_id: "manufacturing",
    object_type_id: "Factory",
    schema_version: "1.0.0",
  };
  const api = vi.fn().mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith("/open")
        ? { target: "/?workspace=explorer" }
        : {
            results: [object],
            has_more: false,
            next_offset: null,
            scope_notice: "One type only",
            explorer_target: "/?workspace=explorer&ontology=manufacturing",
          },
    ),
  ) as unknown as Client;
  const navigate = vi.fn();
  render(
    <Search
      api={api}
      scope="tenant:user:policy"
      ontology="wrong-selection"
      navigate={navigate}
    />,
  );
  expect(
    (
      screen.getByLabelText(
        "Ontology ID (required for Objects)",
      ) as HTMLInputElement
    ).value,
  ).toBe("manufacturing");
  await screen.findByText("<script>name</script>");
  expect(document.querySelector("script")).toBeNull();
  expect(screen.getByText("One type only")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Open <script>name</script>" }),
  );
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/api/v1/studio/search/open",
      "POST",
      expect.objectContaining({
        kind: "object",
        id: object.id,
        ontology_id: "manufacturing",
        object_type_id: "Factory",
        schema_version: "1.0.0",
      }),
    ),
  );
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("/?workspace=explorer"),
  );
});

it("shows searched version and bounded actual matching columns", async () => {
  const api = vi.fn().mockResolvedValue({
    results: [
      {
        ...item,
        kind: "resource",
        id: "e8eb5786-a4b4-426a-950d-d11d9f626684",
        resource_type: "DATASET",
        dataset_version_id: "v1",
        matched_columns: ["<img onerror=alert(1)>", "temperature"],
        columns_truncated: true,
      },
    ],
    has_more: false,
    next_offset: null,
  }) as unknown as Client;
  render(<Search api={api} scope="scope" ontology="" navigate={vi.fn()} />);
  await screen.findByText("Dataset version v1");
  expect(screen.getByText(/Matching columns: <img/)).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
});

it("rejects an old open response after tenant A to B to A", async () => {
  let resolveOpen: (result: unknown) => void = () => {};
  const api = vi.fn().mockImplementation((path: string) =>
    path.endsWith("/open")
      ? new Promise((resolve) => {
          resolveOpen = resolve;
        })
      : Promise.resolve(page),
  ) as unknown as Client;
  const navigate = vi.fn();
  const view = render(
    <Search api={api} scope="A" ontology="" navigate={navigate} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Open Datasets" }));
  view.rerender(<Search api={api} scope="B" ontology="" navigate={navigate} />);
  view.rerender(<Search api={api} scope="A" ontology="" navigate={navigate} />);
  await act(async () => resolveOpen({ target: "/?workspace=files" }));
  expect(navigate).not.toHaveBeenCalled();
});
