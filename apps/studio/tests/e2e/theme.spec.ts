import { test, expect } from "@playwright/test";
import { login } from "./login";

test("top toggle persists a shared Studio and Files palette", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: "light" });
  await login(page);
  // Explicitly set the initial tenant preference; other browser tests share this user.
  await page.evaluate(async () => {
    const session = await (await fetch("/auth/session")).json();
    const send = async (path: string, method = "GET", body?: unknown) => {
      const response = await fetch("/bff", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": session.csrf,
        },
        body: JSON.stringify({
          path,
          method,
          body,
          expected_tenant: session.tenant,
        }),
      });
      if (!response.ok) throw new Error("Theme preference setup failed");
      return response.json();
    };
    const state = await send("/api/v1/studio/personalization");
    await send("/api/v1/studio/personalization", "PUT", {
      expected_revision: state.revision,
      preferences: { ...state.preferences, theme: "light" },
    });
  });
  const project = await page.evaluate(async () => {
    const session = await (await fetch("/auth/session")).json();
    async function create(path: string, body: unknown) {
      const response = await fetch("/bff", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": session.csrf,
        },
        body: JSON.stringify({
          path,
          method: "POST",
          body,
          expected_tenant: session.tenant,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(result));
      return result;
    }
    const project = await create("/api/v1/projects", {
      name: "Theme manufacturing demo",
    });
    await create(`/api/v1/projects/${project.id}/datasets`, {
      name: "Theme machines",
    });
    return project;
  });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto(
    `/?workspace=files&files_scope=project&files_project_id=${project.id}`,
  );
  const files = page.getByRole("region", { name: "Files workspace" });
  await files.getByRole("checkbox", { name: "Select Theme machines" }).check();
  const toggle = page.getByRole("switch", { name: "Dark mode" });
  await expect(toggle).not.toBeChecked();
  await expect(files).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.screenshot({
    path: info.outputPath("theme-light-files.png"),
    fullPage: true,
  });
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toBeChecked();
  await expect(files).toHaveCSS("color-scheme", "dark");
  await expect(files).toHaveCSS("background-color", "rgb(20, 35, 45)");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(13, 23, 30)",
  );
  await expect(
    files.getByRole("complementary", { name: "File details" }),
  ).toHaveCSS("background-color", "rgb(16, 32, 42)");
  await expect(
    files.getByRole("checkbox", { name: "Select Theme machines" }),
  ).toBeChecked();
  await expect(files.getByLabel("Search accessible files")).toHaveCSS(
    "background-color",
    "rgb(12, 26, 34)",
  );
  await page.screenshot({
    path: info.outputPath("theme-dark-files.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(files).toHaveCSS("color-scheme", "dark");
  expect(await (await page.request.get(page.url())).text()).toContain(
    'data-theme="dark"',
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).not.toBeChecked();
  await expect(files).toHaveCSS("color-scheme", "light");
  await expect(files).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.reload();
  await expect(toggle).not.toBeChecked();
  expect(await (await page.request.get(page.url())).text()).toContain(
    'data-theme="light"',
  );
  await page.setViewportSize({ width: 768, height: 1050 });
  await toggle.click();
  await expect(toggle).toBeInViewport();
  await expect(files).toHaveCSS("background-color", "rgb(20, 35, 45)");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("theme-dark-files-768.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("theme is available before sign-in and ignores invalid preference cookies", async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: "foundry-theme",
      value: "invalid",
      url: process.env.STUDIO_ORIGIN || "http://127.0.0.1:3000",
    },
  ]);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const toggle = page.getByRole("switch", { name: "Dark mode" });
  await expect(toggle).toBeChecked();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
