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
      if (!response.ok) throw Error(await response.text());
      return response.status === 204 ? null : response.json();
    },
    { path, method, body },
  );
}

test("C2 type discovery, narrowed objects, opaque identity reload and deletion", async ({
  page,
}, info) => {
  await login(page);
  const ontology = await call(page, "/api/v1/ontologies/manufacturing");
  if (!ontology.active_version) {
    const version = await call(
      page,
      "/api/v1/ontologies/manufacturing/versions/1.0.0",
    );
    if (version.status === "DRAFT")
      await call(
        page,
        "/api/v1/ontologies/manufacturing/versions/1.0.0/publish",
        "POST",
        {},
      );
    await call(
      page,
      "/api/v1/ontologies/manufacturing/versions/1.0.0/activate",
      "POST",
      {},
    );
  }
  const id = "C2/factory ?#東京";
  await call(page, "/api/v1/ontologies/manufacturing/objects/Factory", "POST", {
    object_id: id,
    properties: {
      factoryId: id,
      factoryName: "C2 browser label",
      location: "North",
    },
  });
  await page.goto(
    "/?workspace=search&search_kind=object_type&search_q=Factory",
  );
  const search = page.getByRole("region", { name: "Search", exact: true });
  await expect(
    search.getByRole("button", { name: "Open Factory", exact: true }),
  ).toBeVisible();
  await page.reload();
  await search
    .getByRole("button", { name: "Open Factory", exact: true })
    .click();
  await expect(page).toHaveURL(/workspace=manager.*manager_type=Factory/);
  await page.goBack();
  await search
    .getByRole("button", { name: "Search objects of this type" })
    .click();
  await expect(search.getByLabel("Result type")).toHaveValue("object");
  await expect(
    search.getByLabel("Ontology ID (required for Objects)"),
  ).toHaveValue("manufacturing");
  await search
    .getByLabel("Search names and descriptions")
    .fill("C2 browser label");
  await search
    .getByRole("button", { name: "Search results", exact: true })
    .click();
  await expect(search.getByText(/One type: manufacturing/)).toBeVisible();
  await expect(
    search.getByRole("button", { name: "Continue in Object Explorer" }),
  ).toBeVisible();
  await search
    .getByRole("button", { name: "Open C2 browser label", exact: true })
    .click();
  await expect(page).toHaveURL(/workspace=explorer/);
  await expect(
    page.getByText(`Selected object ${id}`, { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator("pre")
      .filter({ hasText: '"factoryName": "C2 browser label"' }),
  ).toBeVisible();
  const link = page.url();
  await page.reload();
  await expect(
    page
      .locator("pre")
      .filter({ hasText: '"factoryName": "C2 browser label"' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("switch", { name: "Dark mode" }).check();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath("c2-object-narrow-dark.png"),
    fullPage: true,
  });
  await call(
    page,
    `/api/v1/ontologies/manufacturing/objects/Factory?${new URLSearchParams({ object_id: id, expected_version: "1" })}`,
    "DELETE",
  );
  await page.goto(link);
  await expect(
    page.getByText(
      "Object unavailable or schema changed. Refresh Search and try again.",
    ),
  ).toBeVisible();
  await expect(
    page
      .locator("pre")
      .filter({ hasText: '"factoryName": "C2 browser label"' }),
  ).toHaveCount(0);
});

test("C2 uploaded dataset columns open the searched immutable version", async ({
  page,
}, info) => {
  await login(page);
  const project = await call(page, "/api/v1/projects", "POST", {
    name: "C2 schema project",
  });
  const dataset = await call(
    page,
    `/api/v1/projects/${project.id}/datasets`,
    "POST",
    { name: "C2 schema lifecycle" },
  );
  await page.goto(
    `/?workspace=files&files_opened=${dataset.id}&files_selected=${dataset.id}&files_mode=edit`,
  );
  await page
    .getByText("Dataset versions, schema and preview", { exact: true })
    .click();
  await page.getByLabel("Dataset file (up to 1 GiB)").setInputFiles({
    name: "c2.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("c2Sensor,c2SensorUnit\n1,C\n"),
  });
  await page
    .getByRole("button", { name: "Upload new version", exact: true })
    .click();
  await expect(page.getByText(/Version 1 · COMMITTED/)).toBeVisible();
  await page.goto(
    "/?workspace=search&search_resource_type=DATASET&search_q=c2Sensor",
  );
  const search = page.getByRole("region", { name: "Search", exact: true });
  await expect(
    search.getByText("Matching columns: c2Sensor, c2SensorUnit"),
  ).toBeVisible();
  await search
    .getByRole("button", { name: "Open C2 schema lifecycle", exact: true })
    .click();
  await expect(page).toHaveURL(/dataset_version=/);
  await expect(
    page.getByText(/Searched dataset version .*COMMITTED/),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(/Searched dataset version .*COMMITTED/),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("switch", { name: "Dark mode" }).uncheck();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath("c2-dataset-narrow-light.png"),
    fullPage: true,
  });
});
