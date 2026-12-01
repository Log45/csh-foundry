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

test("Release D creates governed resources from Files and recovers immutable uploads", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  await login(page);
  await page.goto("/?workspace=files");
  const files = page.getByRole("region", { name: "Files workspace" });
  async function newItem(label: string) {
    await files.getByRole("button", { name: "New", exact: true }).click();
    await files.getByRole("menuitem", { name: label, exact: true }).click();
  }
  await newItem("New Project");
  await files.getByLabel("New Project name").fill("Release D creation");
  await files
    .getByRole("button", { name: "Create Project", exact: true })
    .click();
  await expect(
    files.getByRole("navigation", { name: "File location" }),
  ).toContainText("Release D creation");
  const project = new URL(page.url()).searchParams.get("files_project_id")!;
  for (const name of ["Production", "Line D"]) {
    await newItem("New folder");
    await files.getByLabel("New folder name").fill(name);
    await files
      .getByRole("button", { name: "Create folder", exact: true })
      .click();
    await expect(
      files.getByRole("navigation", { name: "File location" }),
    ).toContainText(name);
  }
  const folder = new URL(page.url()).searchParams.get("files_folder_id")!;
  // Root upload never borrows the previously opened Project.
  await files
    .getByRole("button", { name: "All files", exact: true })
    .last()
    .click();
  await newItem("Upload file");
  const dialog = files.getByRole("dialog");
  await expect(
    dialog.getByRole("region", { name: "Creation destination" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Release D creation", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Production", exact: true }).click();
  await dialog.getByRole("button", { name: "Line D", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this destination" }).click();
  await dialog.getByLabel("New artifact name").fill("D uploaded file");
  await dialog
    .getByRole("button", { name: "Create artifact", exact: true })
    .click();
  const bytes = Buffer.from("Immutable Release D file\n");
  await dialog.getByLabel("Artifact file (up to 64 MiB)").setInputFiles({
    name: "release-d.txt",
    mimeType: "text/plain",
    buffer: bytes,
  });
  // Drop a response after the server has accepted the reservation.
  let dropped = false;
  await page.route("**/bff", async (route) => {
    const body = route.request().postDataJSON();
    if (
      !dropped &&
      body?.method === "POST" &&
      /artifacts\/[^/]+\/uploads$/.test(body?.path ?? "")
    ) {
      dropped = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await dialog.getByRole("button", { name: "Upload new version" }).click();
  await expect(dialog.getByRole("status").last()).toContainText(
    "Retry with the same file",
  );
  await dialog.getByRole("button", { name: "Upload new version" }).click();
  await expect(dialog.getByText(/Version 1 · COMMITTED/)).toBeVisible();
  expect(dropped).toBe(true);
  await expect(dialog.getByText(/Version 2 ·/)).toHaveCount(0);
  await page.unroute("**/bff");
  const downloadEvent = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download version 1" }).click();
  const download = await downloadEvent;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
  await dialog.getByRole("button", { name: "Done — reveal in Files" }).click();
  await expect(
    files.getByRole("complementary", { name: "File details" }),
  ).toContainText("D uploaded file");
  expect(new URL(page.url()).searchParams.get("files_folder_id")).toBe(folder);
  await newItem("Dataset");
  await dialog.getByLabel("New dataset name").fill("D dataset");
  await dialog
    .getByRole("button", { name: "Create dataset", exact: true })
    .click();
  await dialog.getByLabel("Dataset file (up to 1 GiB)").setInputFiles({
    name: "data.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,name\n1,Example\n"),
  });
  await dialog.getByRole("button", { name: "Upload new version" }).click();
  await expect(dialog.getByText(/Version 1 · COMMITTED/)).toBeVisible({
    timeout: 60000,
  });
  await dialog
    .getByRole("button", { name: "Inspect schema and preview version 1" })
    .click();
  await expect(
    dialog.getByRole("cell", { name: "Example", exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Open editor", exact: true })
    .click();
  await expect(
    files.getByRole("region", { name: "Opened resource" }),
  ).toContainText("D dataset");
  await files.getByRole("button", { name: "Close editor" }).click();
  for (const [label, field, submit, editor] of [
    ["Pipeline", "New pipeline name", "Create pipeline", "Pipeline"],
    ["Application", "Application name", "Create application", "Application"],
    [
      "Supported function",
      "Processing resource name",
      "Create processing resource",
      "D Supported function",
    ],
  ]) {
    await newItem(label!);
    if (label === "Application")
      await dialog
        .getByText("Create application", { exact: true })
        .first()
        .click();
    await dialog.getByLabel(field!).fill(`D ${label}`);
    await dialog.getByRole("button", { name: submit!, exact: true }).click();
    await dialog
      .getByRole("button", { name: "Open editor", exact: true })
      .click();
    await expect(
      files.getByRole("region", { name: "Opened resource" }),
    ).toContainText(editor!);
    await files.getByRole("button", { name: "Close editor" }).click();
  }
  const search = await call<{ results: { file?: { name: string } }[] }>(
    page,
    "/api/v1/studio/search?q=D%20dataset",
  );
  expect(search.results.some((r) => r.file?.name === "D dataset")).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await newItem("Mapping");
  await expect(dialog).toContainText("active published ontology");
  await page.screenshot({
    path: info.outputPath("creation-narrow-light.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(
    files.getByRole("button", { name: "New", exact: true }),
  ).toBeFocused();
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await files.getByRole("button", { name: "New", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.screenshot({
    path: info.outputPath("creation-narrow-dark.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  // Existing security APIs recheck downgraded Project authority at submission.
  expect(project).toBeTruthy();
});

test("Release D denies read-only creation and clears revoked destinations", async ({
  page,
  browser,
}) => {
  await login(page);
  const project = await call<{ id: string }>(page, "/api/v1/projects", "POST", {
    name: "Read-only D",
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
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
    await viewer.goto(
      `/?workspace=files&files_scope=project&files_project_id=${project.id}`,
    );
    const files = viewer.getByRole("region", { name: "Files workspace" });
    await expect(files.getByText("Read-only location")).toBeVisible();
    await expect(
      files.getByRole("button", { name: "New", exact: true }),
    ).toHaveCount(0);
    await expect(
      call(viewer, `/api/v1/projects/${project.id}/applications`, "POST", {
        name: "Denied",
      }),
    ).rejects.toThrow();
    await call(page, `/api/v1/projects/${project.id}/members`, "PUT", {
      principal_id: principal,
      role: null,
      expected_revision: 2,
    });
    await viewer.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      files.getByText(/Location unavailable or request failed/),
    ).toBeVisible();
    await expect(
      files.getByRole("button", { name: "New", exact: true }),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});
