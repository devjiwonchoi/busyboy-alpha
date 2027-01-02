import { expect, test } from "./fixtures";
import { openSettings, openUsage } from "./nav";

const headers = {
  "Cache-Control": "no-cache",
};

test.describe("settings usage 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens Settings and shows by-model usage and auto tiers", async ({
    page,
  }) => {
    const seeded = await page.request.post("/api/usage/test-seed", {
      headers: { ...headers, "content-type": "application/json" },
      data: {
        costUsd: 0.0123,
        model: "anthropic/claude-sonnet-5",
        autoTier: "advanced",
        inputTokens: 20,
        outputTokens: 10,
      },
    });
    expect(seeded.ok()).toBe(true);

    await page.goto("/");
    await openSettings(page);
    await expect(page.getByTestId("settings-usage-link")).toBeVisible();
    await openUsage(page);
    await expect(page.getByTestId("usage-panel")).toBeVisible();
    await expect(page.getByTestId("usage-by-model")).toContainText("Model");
    await expect(page.getByTestId("usage-by-model")).toContainText("Requests");
    await expect(page.getByTestId("usage-by-model")).toContainText("Tokens");
    await expect(page.getByTestId("usage-by-model")).toContainText("Cost");
    await expect(page.getByTestId("usage-by-model")).toContainText(
      "anthropic/claude-sonnet-5",
    );
    await expect(page.getByTestId("usage-by-model")).toContainText("Total");
    await expect(page.getByTestId("usage-auto-tiers")).toContainText("Light");
    await expect(page.getByTestId("usage-auto-tiers")).toContainText("Standard");
    await expect(page.getByTestId("usage-auto-tiers")).toContainText("Advanced");
    await expect(page.getByTestId("usage-auto-tiers")).toContainText("Frontier");
    await expect(
      page.getByTestId("usage-auto-tiers").locator(".stat").filter({ hasText: "Advanced" }),
    ).toContainText("1");
  });
});
