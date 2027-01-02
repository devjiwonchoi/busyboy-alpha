import { expect, test } from "./fixtures";
import { openGatewaySettings, openSettings } from "./nav";

const headers = {
  "Cache-Control": "no-cache",
};

test.describe("shared credit cap", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("blocks chat at the included-credit cap and links to Settings", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();

    const seeded = await page.request.post("/api/usage/test-seed", {
      headers: { ...headers, "content-type": "application/json" },
      data: { costUsd: 5 },
    });
    expect(seeded.ok()).toBe(true);

    const usageBefore = await page.request.get("/api/usage", { headers });
    expect(usageBefore.ok()).toBe(true);
    const before = (await usageBefore.json()) as { allTime: { calls: number } };

    await page.getByLabel("Message").fill("Hello after the included credit is gone");
    await page.getByRole("button", { name: "Send" }).click();

    const notice = page.getByTestId("shared-credit-cap-notice");
    await expect(notice).toBeVisible({ timeout: 45_000 });
    await expect(notice).toContainText(
      "You've used your $5 of included credit. Add your own AI Gateway key to keep going.",
    );
    const settingsLink = notice.getByTestId("shared-credit-settings-link");
    await expect(settingsLink).toBeVisible();
    await expect(settingsLink).toHaveAttribute("href", "/settings#ai-gateway-key");

    const usageAfter = await page.request.get("/api/usage", { headers });
    expect(usageAfter.ok()).toBe(true);
    const after = (await usageAfter.json()) as { allTime: { calls: number } };
    expect(after.allTime.calls).toBe(before.allTime.calls);

    await settingsLink.click();
    await expect(page.getByTestId("key-screen")).toBeVisible();
    await page.getByTestId("key-back").click();
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-shared-credit-usage")).toContainText(
      "$5.00 of $5.00 included credit used",
    );
    await openGatewaySettings(page);
    await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
  });

  test("uses the shared default model for a user without their own Gateway key", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.getByLabel("Message").fill("Hello from included credit");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Hey, I'm here.", { exact: false })).toBeVisible({
      timeout: 45_000,
    });

    await expect
      .poll(async () => {
        const resolved = await page.request.get("/api/usage/test-resolved-model", {
          headers,
        });
        if (!resolved.ok()) return "";
        const body = (await resolved.json()) as { model?: string | null };
        return body.model ?? "";
      })
      .toBe("vercel/auto");
  });

  test("shows included-credit usage in Settings for a capped user", async ({
    page,
  }) => {
    const seeded = await page.request.post("/api/usage/test-seed", {
      headers: { ...headers, "content-type": "application/json" },
      data: { costUsd: 1.23 },
    });
    expect(seeded.ok()).toBe(true);
    await page.goto("/settings");
    await openSettings(page);
    await expect(page.getByTestId("settings-shared-credit-usage")).toContainText(
      "$1.23 of $5.00 included credit used",
    );
  });
});
