import { test, expect, type Page } from "@playwright/test";
import { login } from "./login";
async function call(page: Page, path: string, method = "GET", body?: unknown) {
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
test("Studio Home, app library, favorites, persisted settings and navigation history", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  const nav = page.getByRole("navigation", { name: "Workspaces" });
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await expect(nav.getByText("Search · coming later")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await nav.getByRole("button", { name: "Applications", exact: true }).focus();
  await page.keyboard.press("Enter");
  const library = page.getByRole("region", {
    name: "Applications",
    exact: true,
  });
  await library
    .getByRole("button", { name: "Pin Datasets", exact: true })
    .click();
  await expect(
    nav
      .getByRole("region", { name: "Favorite apps" })
      .getByRole("button", { name: "Datasets", exact: true }),
  ).toBeVisible();
  await expect(
    nav
      .getByRole("region", { name: "Favorite apps" })
      .getByRole("button", { name: "Unpin Datasets", exact: true }),
  ).toBeVisible();
  await library
    .getByRole("button", { name: "Pin Projects", exact: true })
    .click();
  await nav
    .getByRole("button", { name: "Move Projects up", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(
      async () =>
        (await call(page, "/api/v1/studio/personalization")).favorites.filter(
          (x: { kind: string }) => x.kind === "app",
        )[0].id,
    )
    .toBe("projects");
  await nav
    .getByRole("region", { name: "Favorite apps" })
    .getByRole("button", { name: "Unpin Projects", exact: true })
    .click();
  await library
    .getByRole("button", { name: "Launch Datasets", exact: true })
    .click();
  await expect(page).toHaveURL(/files_resource_type=DATASET/);
  await expect(
    page.getByRole("heading", { name: "Files", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Applications", exact: true }),
  ).toBeVisible();
  await nav.getByRole("button", { name: "User settings", exact: true }).click();
  await page.getByLabel("Default landing page").selectOption("applications");
  await page.getByLabel("Recent app count").fill("3");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await call(page, "/api/v1/studio/personalization")).preferences
          .recent_app_count,
    )
    .toBe(3);
  await page.goto("/");
  await expect(page).toHaveURL(/workspace=applications/);
  await expect(page.getByRole("switch", { name: "Dark mode" })).toBeChecked();
  const second = await browser.newContext({ ignoreHTTPSErrors: true });
  const other = await second.newPage();
  await login(other);
  await expect(other).toHaveURL(/workspace=applications/);
  await expect(other.getByRole("switch", { name: "Dark mode" })).toBeChecked();
  await expect(
    other
      .getByRole("navigation", { name: "Workspaces" })
      .getByRole("region", { name: "Favorite apps" })
      .getByRole("button", { name: "Datasets", exact: true }),
  ).toBeVisible();
  await second.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    library.getByRole("button", { name: "Launch Datasets", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("studio-library-narrow-dark.png"),
    fullPage: true,
  });
  await nav.getByRole("button", { name: "User settings", exact: true }).click();
  await page
    .getByRole("button", { name: "Clear recent history", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await call(page, "/api/v1/studio/personalization")).recent.length,
    )
    .toBe(0);
  expect(errors).toEqual([]);
});
test("resource favorites survive move/rename, reopen by ID, and hide archived metadata", async ({
  page,
}) => {
  await login(page);
  const project = await call(page, "/api/v1/projects", "POST", {
    name: "Studio favorite test",
  });
  const resource = await call(
    page,
    `/api/v1/projects/${project.id}/applications`,
    "POST",
    { name: "Private app" },
  );
  const folder = await call(
    page,
    `/api/v1/projects/${project.id}/folders`,
    "POST",
    { name: "Moved" },
  );
  await call(page, "/api/v1/studio/favorites", "PUT", {
    kind: "resource",
    id: resource.id,
    enabled: true,
  });
  await call(page, `/api/v1/resources/${resource.id}`, "PATCH", {
    name: "Renamed app",
    folder_id: folder.id,
    expected_revision: 1,
  });
  await page.goto("/?workspace=home");
  const nav = page.getByRole("navigation", { name: "Workspaces" });
  await nav.getByRole("button", { name: "Renamed app", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`files_opened=${resource.id}`));
  await expect(
    page
      .getByRole("region", { name: "Opened resource" })
      .getByRole("heading", { name: "Renamed app", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "View", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await call(page, `/api/v1/resources/${resource.id}/archive`, "POST", {
    expected_revision: 2,
  });
  await page.goto("/?workspace=home");
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Renamed app", exact: true }),
  ).toHaveCount(0);
  expect(
    JSON.stringify(await call(page, "/api/v1/studio/personalization")),
  ).not.toContain("Renamed app");
  await page
    .getByLabel("Tenant", { exact: true })
    .selectOption({ label: "Other E2E" });
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Renamed app", exact: true }),
  ).toHaveCount(0);
  await nav.getByRole("button", { name: "Applications", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Launch Ontology Manager", exact: true }),
  ).toBeDisabled();
  await nav.getByRole("button", { name: "User settings", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "User settings", exact: true }),
  ).toBeVisible();
  await nav.getByRole("button", { name: "Files", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Files", exact: true }),
  ).toBeVisible();
});

test("revocation removes favorite metadata and logout clears navigation", async ({
  page,
  browser,
}) => {
  await login(page);
  const project = await call(page, "/api/v1/projects", "POST", {
    name: "Revocation Studio",
  });
  const resource = await call(
    page,
    `/api/v1/projects/${project.id}/applications`,
    "POST",
    { name: "Revoked confidential app" },
  );
  const viewerContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const viewer = await viewerContext.newPage();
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
  await call(viewer, "/api/v1/studio/favorites", "PUT", {
    kind: "resource",
    id: resource.id,
    enabled: true,
  });
  await viewer.goto("/?workspace=home");
  const nav = viewer.getByRole("navigation", { name: "Workspaces" });
  await expect(
    nav.getByRole("button", { name: "Revoked confidential app", exact: true }),
  ).toBeVisible();
  await call(page, `/api/v1/projects/${project.id}/members`, "PUT", {
    principal_id: principal,
    role: null,
    expected_revision: 2,
  });
  await viewer.reload();
  await expect(
    viewer.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Revoked confidential app", exact: true }),
  ).toHaveCount(0);
  expect(
    JSON.stringify(await call(viewer, "/api/v1/studio/personalization")),
  ).not.toContain("Revoked confidential app");
  await viewer.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    viewer.getByRole("button", { name: "Sign in with OpenID Connect" }),
  ).toBeVisible();
  await expect(nav).toHaveCount(0);
  await viewerContext.close();
});
