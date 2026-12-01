import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
export async function startSignIn(
  page: Page,
  subject = "operator",
  path = "/",
) {
  await page.route("https://127.0.0.1/oidc/**", async (route) => {
    const target = new URL(
      route
        .request()
        .url()
        .replace("https://127.0.0.1/", "https://127.0.0.1:8443/"),
    );
    if (subject !== "operator" && target.pathname.endsWith("/authorize"))
      target.searchParams.set("login_hint", subject);
    const result = await route.fetch({
      url: target.toString(),
      maxRedirects: 0,
    });
    await route.fulfill({ response: result });
  });
  await page.goto(path);
  await page
    .getByRole("button", { name: "Sign in with OpenID Connect" })
    .click();
}

export async function signIn(page: Page, subject = "operator") {
  await startSignIn(page, subject);
  await expect(page.getByLabel("Tenant", { exact: true })).toBeVisible();
}

export async function login(page: Page, subject = "operator") {
  await signIn(page, subject);
  const option = page
    .getByLabel("Tenant", { exact: true })
    .locator("option")
    .filter({ hasText: "Manufacturing test tenant" });
  await page
    .getByLabel("Tenant", { exact: true })
    .selectOption((await option.getAttribute("value")) ?? "");
  await expect(
    page.getByRole("heading", { name: "manufacturing", exact: true }),
  ).toBeVisible();
}

/** Launch from the shared catalog; the compact sidebar no longer lists every app. */
export async function openApp(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Workspaces" })
    .getByRole("button", { name: "Applications", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Applications", exact: true })
    .getByRole("button", { name: `Launch ${name}`, exact: true })
    .click();
}
