import { expect, test } from "@playwright/test";

test.describe("GitHub App API 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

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
    const headers = { "x-test-user-id": "tester" };
    const status = await request.get("/api/github/status", { headers });
    expect(status.status()).toBe(200);
    await expect(status.json()).resolves.toEqual({
      configured: false,
      installations: [],
      fallbackPatConfigured: false,
    });

    const repos = await request.get("/api/github/repos", { headers });
    expect(repos.status()).toBe(200);
    await expect(repos.json()).resolves.toEqual({ repos: [] });
  });
});
