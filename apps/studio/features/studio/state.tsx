"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Client } from "@/lib/api";
import type { components } from "@/lib/api-schema";
export type State = components["schemas"]["StudioState"];
export type Identity = components["schemas"]["StudioIdentity"];
export type Item = components["schemas"]["StudioItem"];
export type Preferences = components["schemas"]["StudioPreferences"];
export type App = components["schemas"]["AppRegistration"];
export type Open = components["schemas"]["StudioOpen"];
const base = "/api/v1/studio";
export function useStudio(api: Client, scope: string, enabled: boolean) {
  const [result, set] = useState<{ scope: string; state: State }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const saving = useRef(false);
  const state = result?.scope === scope && enabled ? result.state : undefined;
  const current = useRef({ scope, enabled });
  current.current = { scope, enabled };
  async function refresh() {
    const read = ++generation.current;
    const response = await api<State>(`${base}/personalization`);
    if (
      read === generation.current &&
      current.current.scope === scope &&
      current.current.enabled
    ) {
      set((previous) =>
        previous?.scope === scope && previous.state.revision > response.revision
          ? previous
          : { scope, state: response },
      );
      setError("");
    }
    return response;
  }
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => {
      // Drop metadata before revalidation, including focus after permission changes.
      set(undefined);
      void refresh().catch(() => {
        if (live)
          setError(
            "Studio preferences unavailable. Retry to load your navigation.",
          );
      });
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      live = false;
      generation.current++;
      window.removeEventListener("focus", load);
    };
  }, [api, scope, enabled]);
  async function mutate(path: string, method: string, body?: unknown) {
    if (!enabled) return;
    if (saving.current) {
      setError("A navigation change is being saved. Retry when it finishes.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await api<State>(`${base}${path}`, method, body);
      if (current.current.scope === scope && current.current.enabled)
        set((previous) =>
          previous?.scope === scope &&
          previous.state.revision > response.revision
            ? previous
            : { scope, state: response },
        );
    } catch {
      if (current.current.scope === scope && current.current.enabled) {
        try {
          await refresh();
        } catch {
          set(undefined);
        }
        setError(
          "Could not save navigation. Preferences were reloaded; retry your change.",
        );
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function launch(
    identity: Identity,
    mode: Open["mode"] = "view",
    ontology_id?: string,
  ) {
    setError("");
    try {
      const launch = await api<components["schemas"]["StudioLaunch"]>(
        `${base}/open`,
        "POST",
        { kind: identity.kind, id: identity.id, mode, ontology_id },
      );
      if (current.current.scope !== scope || !current.current.enabled) return;
      await refresh();
      if (current.current.scope !== scope || !current.current.enabled) return;
      return launch.target;
    } catch {
      if (current.current.scope === scope && current.current.enabled) {
        set(undefined);
        try {
          await refresh();
        } catch {
          /* Remain empty until revalidation succeeds. */
        }
        setError(
          "This item is unavailable or requires additional context. Refresh permissions and retry.",
        );
      }
    }
  }
  const favorite = (identity: Identity, enabled: boolean) =>
    mutate("/favorites", "PUT", {
      kind: identity.kind,
      id: identity.id,
      enabled,
    });
  const save = (preferences: Preferences) =>
    state &&
    mutate("/personalization", "PUT", {
      expected_revision: state.revision,
      preferences,
    });
  const reorder = (items: Item[]) =>
    state &&
    mutate("/favorites/order", "PUT", {
      expected_revision: state.revision,
      favorites: items.map(({ kind, id }) => ({ kind, id })),
    });
  const clear = () => mutate("/recent", "DELETE");
  return {
    state,
    error,
    busy,
    refresh,
    favorite,
    save,
    reorder,
    clear,
    launch,
  };
}
export type Studio = ReturnType<typeof useStudio>;
export const StudioContext = createContext<Studio | null>(null);
export const useStudioContext = () => useContext(StudioContext);
export function ResourcePin({ id, name }: { id: string; name: string }) {
  const studio = useStudioContext();
  if (!studio?.state) return null;
  const pinned = studio.state.favorites.some(
    (x) => x.kind === "resource" && x.id === id,
  );
  return (
    <button
      disabled={studio.busy}
      aria-pressed={pinned}
      onClick={() => void studio.favorite({ kind: "resource", id }, !pinned)}
    >
      {pinned ? "Unpin" : "Pin"} {name}
    </button>
  );
}
