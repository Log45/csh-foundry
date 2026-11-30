// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { ThemeToggle } from "../components/theme-toggle";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
  document.cookie = "foundry-theme=; Path=/; Max-Age=0";
});

function systemPreference(dark = false) {
  const listeners = new Set<() => void>();
  const media = {
    matches: dark,
    addEventListener: (_event: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", () => media);
  return (next: boolean) => {
    act(() => {
      media.matches = next;
      listeners.forEach((listener) => listener());
    });
  };
}

it("uses the system preference until the user explicitly selects a mode", () => {
  const system = systemPreference();
  render(<ThemeToggle />);
  const toggle = screen.getByRole("switch", { name: "Dark mode" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  system(true);
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle);
  expect(document.documentElement.dataset.theme).toBe("light");
  system(false);
  system(true);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
});

it("switches both directions and persists only a public display cookie", () => {
  render(<ThemeToggle initialTheme="light" />);
  const toggle = screen.getByRole("switch", { name: "Dark mode" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.cookie).toContain("foundry-theme=dark");
  fireEvent.click(toggle);
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.cookie).toContain("foundry-theme=light");
  expect(localStorage.length).toBe(0);
});

it("honors the server-provided choice over the operating system", () => {
  systemPreference(false);
  render(<ThemeToggle initialTheme="dark" />);
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
});

it("still switches the current page when browser cookies are blocked", () => {
  vi.spyOn(Document.prototype, "cookie", "set").mockImplementation(() => {
    throw new Error("Cookies blocked");
  });
  render(<ThemeToggle initialTheme="light" />);
  fireEvent.click(screen.getByRole("switch"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
});
