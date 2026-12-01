import { test, expect } from "@playwright/test";
import { login } from "./login";
test("global search keyboard, history, opening, themes and responsive layout", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  const nav = page.getByRole("navigation", { name: "Workspaces" });
  const trigger = nav.getByRole("button", { name: "Search", exact: true });
  await trigger.focus();
  await page.keyboard.press("Control+j");
  const dialog = page.getByRole("dialog", { name: "Quicksearch" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeFocused();
  await dialog.getByRole("combobox").fill("Datasets");
  await expect(dialog.getByRole("option").first()).toContainText("Datasets");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("combobox").fill("Datasets");
  await dialog.getByRole("button", { name: "View all search results" }).click();
  await expect(page).toHaveURL(/workspace=search.*search_q=Datasets/);
  const search = page.getByRole("region", { name: "Search", exact: true });
  await expect(
    search.getByRole("button", { name: "Open Datasets", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(search.getByLabel("Search names and descriptions")).toHaveValue(
    "Datasets",
  );
  await search.getByLabel("Result type").selectOption("project");
  await search
    .getByRole("button", { name: "Search results", exact: true })
    .click();
  await expect(search.getByText("No matching results.")).toBeVisible();
  await page.goBack();
  await expect(search.getByLabel("Result type")).toHaveValue("all");
  await expect(
    search.getByRole("button", { name: "Open Datasets", exact: true }),
  ).toBeVisible();
  await search
    .getByRole("button", { name: "Open Datasets", exact: true })
    .click();
  await expect(page).toHaveURL(/workspace=files/);
  await expect(page).toHaveURL(/files_resource_type=DATASET/);
  await page.goBack();
  await expect(search).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("switch", { name: "Dark mode" }).check();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await expect(
    search.getByRole("button", { name: "Open Datasets", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("search-narrow-dark.png"),
    fullPage: true,
  });
  await page.getByRole("switch", { name: "Dark mode" }).uncheck();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await page.screenshot({
    path: info.outputPath("quicksearch-narrow-light.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  expect(errors).toEqual([]);
});

async function call(
  page: import("@playwright/test").Page,
  path: string,
  method = "GET",
  body?: unknown,
) {
  return page.evaluate(
    async ({ path, method, body }) => {
      const session = await (await fetch("/auth/session")).json();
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
      const result = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(result));
      return result;
    },
    { path, method, body },
  );
}
test("search lifecycle, direct resource opening, revocation, tenant switching and logout", async ({
  page,
  browser,
}) => {
  await login(page);
  const project = await call(page, "/api/v1/projects", "POST", {
    name: "Search C1 lifecycle",
  });
  const resource = await call(
    page,
    `/api/v1/projects/${project.id}/applications`,
    "POST",
    { name: "Search C1 secret" },
  );
  const folder = await call(
    page,
    `/api/v1/projects/${project.id}/folders`,
    "POST",
    { name: "Search destination" },
  );
  await call(page, `/api/v1/resources/${resource.id}`, "PATCH", {
    name: "Search C1 renamed",
    folder_id: folder.id,
    expected_revision: 1,
  });
  const url = "/?workspace=search&search_q=Search%20C1&search_kind=resource";
  await page.goto(url);
  const search = page.getByRole("region", { name: "Search", exact: true });
  await expect(
    search.getByText("Application draft", { exact: true }),
  ).toBeVisible();
  await expect(
    search.getByText("Search C1 lifecycle / Search destination", {
      exact: true,
    }),
  ).toBeVisible();
  await search
    .getByRole("button", { name: "Open Search C1 renamed", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`files_opened=${resource.id}`));
  await expect(
    page
      .getByRole("region", { name: "Opened resource" })
      .getByRole("heading", { name: "Search C1 renamed", exact: true }),
  ).toBeVisible();
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const viewer = await context.newPage();
  await login(viewer, "application-viewer");
  const principal = await viewer.evaluate(
    async () =>
      (await (await fetch("/auth/session")).json()).me.principal.principal_id,
  );
  await call(page, `/api/v1/projects/${project.id}/members`, "PUT", {
    principal_id: principal,
    role: "viewer",
    expected_revision: 1,
  });
  await viewer.goto(url);
  const results = viewer.getByRole("region", { name: "Search", exact: true });
  await expect(
    results.getByRole("button", {
      name: "Open Search C1 renamed",
      exact: true,
    }),
  ).toBeVisible();
  await call(page, `/api/v1/projects/${project.id}/members`, "PUT", {
    principal_id: principal,
    role: null,
    expected_revision: 2,
  });
  await viewer.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(results.getByText("No matching results.")).toBeVisible();
  await expect(
    viewer.getByText("Search C1 renamed", { exact: true }),
  ).toHaveCount(0);
  expect(
    JSON.stringify(await call(viewer, "/api/v1/studio/search?q=Search%20C1")),
  ).not.toContain("Search C1 renamed");
  await viewer.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    viewer.getByRole("button", { name: "Sign in with OpenID Connect" }),
  ).toBeVisible();
  await expect(results).toHaveCount(0);
  await context.close();
  await page.goto(url);
  await expect(
    search.getByRole("button", { name: "Open Search C1 renamed", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Tenant", { exact: true })
    .selectOption({ label: "Other E2E" });
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Search C1 renamed", { exact: true }),
  ).toHaveCount(0);
  await page.goto(url);
  await expect(search.getByText("No matching results.")).toBeVisible();
  await expect(
    page.getByText("Search C1 renamed", { exact: true }),
  ).toHaveCount(0);
});
