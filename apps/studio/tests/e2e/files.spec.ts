import { test, expect, type Page } from "@playwright/test";
import { login } from "./login";
async function call<T>(
  page: Page,
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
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
      const data = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(data));
      return data;
    },
    { path, method, body },
  );
}
test("Files manufacturing navigation, history, details, actions and responsive layout", async ({
  page,
}, info) => {
  await login(page);
  const project = await call<{ id: string }>(page, "/api/v1/projects", "POST", {
    name: "Manufacturing Files Demo",
  });
  const root = await call<{ id: string }>(
    page,
    `/api/v1/projects/${project.id}/folders`,
    "POST",
    { name: "Production" },
  );
  const child = await call<{ id: string }>(
    page,
    `/api/v1/projects/${project.id}/folders`,
    "POST",
    { name: "Line A", parent_id: root.id },
  );
  await call(page, `/api/v1/projects/${project.id}/datasets`, "POST", {
    name: "Machines",
    description: "Canonical manufacturing machines",
    folder_id: child.id,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("navigation", { name: "Workspaces" })
    .getByRole("button", { name: "Files", exact: true })
    .click();
  const files = page.getByRole("region", { name: "Files workspace" });
  await expect(
    files.getByRole("button", { name: "Open Manufacturing Files Demo" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("files-landing-1440.png"),
    fullPage: true,
  });
  await files
    .getByRole("button", { name: "Open Manufacturing Files Demo" })
    .focus();
  await page.keyboard.press("Enter");
  await files.getByRole("button", { name: "Open Production" }).focus();
  await page.keyboard.press("Enter");
  await files.getByRole("button", { name: "Open Line A" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    files.getByRole("button", { name: "Open Machines" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("files-nested.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(
    files.getByRole("button", { name: "Open Machines" }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    files.getByRole("button", { name: "Open Line A" }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    files.getByRole("button", { name: "Open Machines" }),
  ).toBeVisible();
  await files.getByRole("checkbox", { name: "Select Machines" }).focus();
  await page.keyboard.press("Space");
  await expect(
    files.getByRole("complementary", { name: "File details" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("files-details.png"),
    fullPage: true,
  });
  await files.getByLabel("Search accessible files").focus();
  await page.keyboard.type("Machines");
  await files.getByLabel("Resource type", { exact: true }).focus();
  await expect(
    files.getByLabel("Resource type", { exact: true }),
  ).toBeFocused();
  await page.keyboard.press("d");
  await page.keyboard.press("Tab");
  await expect(files.getByLabel("Resource type", { exact: true })).toHaveValue(
    "DATASET",
  );
  await expect(
    files.getByRole("button", { name: "Open Machines" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("files-search.png"),
    fullPage: true,
  });
  await files.getByRole("checkbox", { name: "Select Machines" }).check();
  await files.getByText("Rename, move or archive", { exact: true }).click();
  await files.getByLabel("Asset name").fill("Machines revised");
  await files.getByRole("button", { name: "Save changes" }).click();
  await expect(
    files.getByRole("button", { name: "Open Machines revised" }),
  ).toBeVisible();
  await files.getByRole("button", { name: "Open Machines revised" }).click();
  await expect(
    files.getByRole("region", { name: "Opened resource" }),
  ).toBeVisible();
  await files.getByRole("button", { name: "Close editor" }).click();
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await files.getByRole("button", { name: "Filters", exact: true }).click();
    await expect(
      files.getByLabel("Resource type", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`files-${width}.png`),
      fullPage: true,
    });
    await files.getByRole("button", { name: "Filters", exact: true }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = "2";
  });
  await expect(
    files.getByRole("button", { name: "Open Machines revised" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("files-200-percent.png"),
    fullPage: true,
  });
});

test("Files creation, governed share, lazy move, conflicts and archive", async ({
  page,
}) => {
  await login(page);
  const project = await call<{ id: string }>(page, "/api/v1/projects", "POST", {
    name: "Files action demo",
  });
  const target = await call<{ id: string }>(page, "/api/v1/projects", "POST", {
    name: "Files share target",
  });
  await page.goto(
    `/?workspace=files&files_scope=project&files_project_id=${project.id}`,
  );
  const files = page.getByRole("region", { name: "Files workspace" });
  await files.getByRole("button", { name: "New", exact: true }).click();
  await files.getByRole("menuitem", { name: "New folder" }).click();
  await files.getByLabel("New folder name").fill("Destination");
  await files
    .getByRole("button", { name: "Create folder", exact: true })
    .click();
  await files
    .getByRole("button", { name: "Files in Project", exact: true })
    .click();
  await expect(
    files.getByRole("button", { name: "Open Destination" }),
  ).toBeVisible();
  await files.getByRole("button", { name: "New", exact: true }).click();
  await files.getByRole("menuitem", { name: "Dataset", exact: true }).click();
  await files.getByLabel("New dataset name").fill("Action machines");
  await files
    .getByRole("button", { name: "Create dataset", exact: true })
    .click();
  await files.getByRole("button", { name: "Done — reveal in Files" }).click();
  await expect(
    files.getByRole("button", { name: "Open Action machines" }),
  ).toBeVisible();
  const rows = await call<{
    entries: { resource: { id: string; revision: number } | null }[];
  }>(page, `/api/v1/files/browse?scope=project&project_id=${project.id}`);
  const resource = rows.entries.find((e) => e.resource)!.resource!;
  if (process.env.FOUNDRY_ARTIFACT_BACKEND === "s3") {
    await files.getByRole("button", { name: "Open Action machines" }).click();
    await files
      .getByText("Dataset versions, schema and preview", { exact: true })
      .click();
    await files
      .getByLabel("Dataset file (up to 1 GiB)")
      .setInputFiles(
        new URL("../../../../fixtures/machines.csv", import.meta.url).pathname,
      );
    await files
      .getByRole("button", { name: "Upload new version", exact: true })
      .click();
    await expect(files.getByText(/Version 1 · COMMITTED/)).toBeVisible({
      timeout: 60000,
    });
    await files.getByRole("button", { name: "Close editor" }).click();
  }
  await files.getByRole("checkbox", { name: "Select Action machines" }).check();
  await files.getByText("Sharing for Action machines", { exact: true }).click();
  await files.getByLabel("Sharing target Project ID").fill(target.id);
  await files
    .getByRole("button", { name: "Share resource", exact: true })
    .click();
  await expect(
    files.getByRole("complementary", { name: "File details" }),
  ).toHaveCount(0);
  const shared = await call<{ entries: { id: string }[] }>(
    page,
    `/api/v1/files/browse?scope=shared&project_id=${target.id}`,
  );
  expect(shared.entries.map((e) => e.id)).toContain(resource.id);
  await files.getByRole("checkbox", { name: "Select Action machines" }).check();
  await files.getByText("Rename, move or archive", { exact: true }).click();
  await files
    .getByRole("button", { name: "Choose destination within Project" })
    .click();
  await files
    .getByRole("region", { name: "Move destination" })
    .getByRole("button", { name: "Destination", exact: true })
    .click();
  await files.getByRole("button", { name: "Use this destination" }).click();
  await files
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    files.getByRole("button", { name: "Open Action machines" }),
  ).toHaveCount(0);
  await files.getByRole("button", { name: "Open Destination" }).click();
  await files.getByRole("checkbox", { name: "Select Action machines" }).check();
  await files.getByText("Rename, move or archive", { exact: true }).click();
  const latest = await call<{ revision: number; folder_id: string }>(
    page,
    `/api/v1/resources/${resource.id}`,
  );
  await call(page, `/api/v1/resources/${resource.id}`, "PATCH", {
    name: "Server revision",
    folder_id: latest.folder_id,
    expected_revision: latest.revision,
  });
  await files.getByLabel("Asset name").fill("Stale revision");
  await files
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(files.getByRole("alert")).toContainText("revision_changed");
  await files.getByRole("button", { name: "Reload current state" }).click();
  await files.getByRole("checkbox", { name: "Select Server revision" }).check();
  await files.getByText("Rename, move or archive", { exact: true }).click();
  await files.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(
    files.getByRole("button", { name: "Open Server revision" }),
  ).toHaveCount(0);
});
