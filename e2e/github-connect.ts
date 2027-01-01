import { expect, type Page } from "@playwright/test";

const MOCK_INSTALLATION_ID = "42";

export async function connectMockGithub(page: Page) {
  const install = await page.request.get("/api/github/install", {
    maxRedirects: 0,
    headers: { "Cache-Control": "no-cache" },
  });
  expect(install.status(), await install.text()).toBe(302);
  const location = install.headers().location ?? "";
  const state = new URL(location).searchParams.get("state") ?? "";
  expect(state).toBeTruthy();

  const callback = await page.request.get(
    `/api/github/callback?code=mock-e2e-code&state=${encodeURIComponent(state)}&installation_id=${MOCK_INSTALLATION_ID}`,
    {
      maxRedirects: 0,
      headers: { "Cache-Control": "no-cache" },
    },
  );
  expect(callback.status(), await callback.text()).toBe(302);

  const status = await page.request.get("/api/github/status", {
    headers: { "Cache-Control": "no-cache" },
  });
  expect(status.ok()).toBe(true);
  const body = (await status.json()) as {
    configured: boolean;
    installations: Array<{ installationId: string }>;
  };
  expect(body.configured).toBe(true);
  expect(body.installations.map((row) => row.installationId)).toContain(MOCK_INSTALLATION_ID);
}
