"use client";

import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

export function ThemeToggle({ initialTheme }: { initialTheme?: Theme }) {
  const [theme, setTheme] = useState<Theme>(initialTheme ?? "light");
  const [explicit, setExplicit] = useState(!!initialTheme);

  useEffect(() => {
    if (explicit) return;
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setTheme(preference.matches ? "dark" : "light");
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, [explicit]);

  useEffect(() => {
    const apply = (event: Event) => {
      const value = (event as CustomEvent).detail as Theme | null;
      const cookie = document.cookie
        .split("; ")
        .find((x) => x.startsWith("foundry-theme="))
        ?.split("=")[1];
      const fallback = cookie === "light" || cookie === "dark" ? cookie : null;
      const next =
        value ??
        fallback ??
        (window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light");
      setTheme(next);
      setExplicit(!!value || !!fallback);
      document.documentElement.dataset.theme = next;
    };
    window.addEventListener("studio-theme", apply);
    return () => window.removeEventListener("studio-theme", apply);
  }, []);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setExplicit(true);
    window.dispatchEvent(
      new CustomEvent("studio-theme-change", { detail: next }),
    );
    document.documentElement.dataset.theme = next;
    // This public display preference is separate from authentication/session state.
    try {
      document.cookie = `foundry-theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
    } catch {
      // Browsers that block cookies can still switch themes for the current page.
    }
  }

  return (
    <button
      className="theme-toggle"
      type="button"
      role="switch"
      aria-label="Dark mode"
      aria-checked={theme === "dark"}
      onClick={toggle}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        {theme === "dark" ? (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </>
        )}
      </svg>
      <span>{theme === "dark" ? "Dark mode" : "Light mode"}</span>
      <span className="theme-switch-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}
