import { expect, test } from "./fixtures";
import { openModelSettings, openSettings } from "./nav";

test.describe("GitHub App API 390x844", () => {
  test.use({ githubConnected: false, viewport: { width: 390, height: 844 } });

  test("rejects unauthenticated GitHub status and repos requests", async ({
    playwright,
    baseURL,
  }) => {
    for (const path of ["/api/github/status", "/api/github/repos"]) {
      const request = await playwright.request.newContext({ baseURL });
      const response = await request.get(path);
      expect(response.status()).toBe(401);
      await request.dispose();
    }
  });

  test("returns authenticated GitHub status and repo listing", async ({
    request,
  }) => {
    const headers = { "Cache-Control": "no-cache" };
    const status = await request.get("/api/github/status", { headers });
    expect(status.status()).toBe(200);
    await expect(status.json()).resolves.toEqual({
      configured: true,
      installations: [],
      fallbackPatConfigured: false,
    });

    const repos = await request.get("/api/github/repos", { headers });
    expect(repos.status()).toBe(200);
    await expect(repos.json()).resolves.toEqual({ repos: [] });
  });

  test("settings GitHub section reflects configured /api/github/status with no installations", async ({
    page,
  }) => {
    await page.goto("/");
    const status = await page.request.get("/api/github/status", {
      headers: { "Cache-Control": "no-cache" },
    });
    expect(status.status()).toBe(200);
    const body = (await status.json()) as {
      configured: boolean;
      installations: unknown[];
      fallbackPatConfigured: boolean;
    };
    expect(body).toEqual({
      configured: true,
      installations: [],
      fallbackPatConfigured: false,
    });

    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    const github = page.getByTestId("settings-github");
    await expect(github).toBeVisible();
    await expect(github.getByRole("heading", { name: "GitHub" })).toBeVisible();
    await expect(page.getByTestId("settings-github-connect")).toBeVisible();
    await expect(page.getByTestId("settings-github-connect")).toHaveAttribute(
      "href",
      "/api/github/install",
    );
    await expect(page.getByTestId("settings-github-unconfigured")).toHaveCount(0);
    await expect(page.getByTestId("settings-github-fallback")).toHaveCount(0);
    await expect(page.getByTestId("settings-github-error")).toHaveCount(0);
  });

  test("settings GitHub section reflects unconfigured /api/github/status", async ({
    page,
  }) => {
    await page.route("**/api/github/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: false,
          installations: [],
          fallbackPatConfigured: false,
        }),
      });
    });

    await page.goto("/");
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    const github = page.getByTestId("settings-github");
    await expect(github).toBeVisible();
    await expect(github.getByRole("heading", { name: "GitHub" })).toBeVisible();
    await expect(page.getByTestId("settings-github-unconfigured")).toContainText(
      "GitHub App environment variables are not configured.",
    );
    await expect(page.getByTestId("settings-github-connect")).toHaveCount(0);
    await expect(page.getByTestId("settings-github-fallback")).toHaveCount(0);
    await expect(page.getByTestId("settings-github-error")).toHaveCount(0);
  });

  test("settings GitHub section shows Connect GitHub when configured with no installations", async ({
    page,
  }) => {
    await page.route("**/api/github/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          installations: [],
          fallbackPatConfigured: false,
        }),
      });
    });

    await page.goto("/");
    await openSettings(page);
    await expect(page.getByTestId("settings-github-connect")).toBeVisible();
    await expect(page.getByTestId("settings-github-connect")).toHaveAttribute(
      "href",
      "/api/github/install",
    );
    await expect(page.getByTestId("settings-github-connect")).toHaveText("Connect GitHub");
    await expect(page.getByTestId("settings-github-unconfigured")).toHaveCount(0);
  });

  test("settings GitHub section lists linked accounts and disconnects them", async ({
    page,
  }) => {
    let linked = true;
    await page.route("**/api/github/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          fallbackPatConfigured: false,
          installations: linked
            ? [
                {
                  installationId: "42",
                  accountLogin: "acme",
                  accountType: "Organization",
                  allowedRepoCount: 2,
                  writableRepoCount: 1,
                },
              ]
            : [],
        }),
      });
    });
    await page.route("**/api/github/installations/**", async (route) => {
      if (route.request().method() !== "DELETE") {
        await route.continue();
        return;
      }
      expect(route.request().url()).toContain("/api/github/installations/42");
      linked = false;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.goto("/");
    await openSettings(page);
    const installation = page.getByTestId("settings-github-installation");
    await expect(installation).toBeVisible();
    await expect(page.getByTestId("settings-github-account")).toHaveText("acme");
    await expect(page.getByTestId("settings-github-repos")).toHaveText(
      "2 readable · 1 writable",
    );
    await expect(page.getByTestId("settings-github-manage")).toHaveAttribute(
      "href",
      "/api/github/install",
    );
    await expect(page.getByTestId("settings-github-manage")).toHaveText(
      "Connect another account / Manage",
    );

    const disconnect = page.getByTestId("settings-github-disconnect");
    const box = await disconnect.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await disconnect.click();
    await expect(page.getByTestId("settings-github-connect")).toBeVisible();
    await expect(page.getByTestId("settings-github-installation")).toHaveCount(0);
  });

  test("settings GitHub section shows an inline error when status fails", async ({
    page,
  }) => {
    await page.route("**/api/github/status", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "GitHub status unavailable" }),
      });
    });

    await page.goto("/");
    await openSettings(page);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await openModelSettings(page);
    await expect(page.getByText("Main router model")).toBeVisible();
    const error = page.getByTestId("settings-github-error");
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toHaveAttribute("aria-live", "assertive");
    await expect(error).toHaveAttribute("data-slot", "field-error");
    await expect(error).toHaveText("GitHub status unavailable");
    await expect(error.locator("strong")).toHaveCount(0);
    await expect(page.getByTestId("settings-github-connect")).toHaveCount(0);
  });

  test("settings GitHub section notes a fallback token when the App is unconfigured", async ({
    page,
  }) => {
    await page.route("**/api/github/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: false,
          installations: [],
          fallbackPatConfigured: true,
        }),
      });
    });

    await page.goto("/");
    await openSettings(page);
    await expect(page.getByTestId("settings-github-unconfigured")).toBeVisible();
    await expect(page.getByTestId("settings-github-fallback")).toContainText(
      "A fallback GitHub token is configured for the default repository.",
    );
    await expect(page.getByTestId("settings-github")).not.toContainText("ghp_");
  });
});
