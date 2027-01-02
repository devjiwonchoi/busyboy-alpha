import { expect, test } from "./fixtures";
import { openSettings } from "./nav";

test.describe("settings difficulty models 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens Settings and saves a model per difficulty", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    await expect(page.getByTestId("settings-difficulty-models")).toBeVisible();
    await expect(page.getByTestId("settings-difficulty-models")).toContainText(
      "Model per difficulty",
    );
    await expect(page.getByTestId("settings-difficulty-models")).toContainText(
      "vercel/auto picks a model for each request. Choose a model to use for a difficulty instead.",
    );
    await expect(page.getByTestId("difficulty-light-row")).toContainText("Light");
    await expect(page.getByTestId("difficulty-light-row")).toContainText(
      "Short answers and quick edits",
    );
    await expect(page.getByTestId("difficulty-light-row")).toContainText("Auto");

    await page.getByTestId("difficulty-light-row").click();
    await expect(page.getByTestId("difficulty-tier-sheet")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("Light requests");
    await expect(page.getByTestId("difficulty-light-auto")).toContainText(
      "Auto (vercel/auto decides)",
    );
    const sonnet = page
      .getByTestId("difficulty-light-option")
      .filter({ hasText: "anthropic/claude-sonnet-5.6" });
    await expect(sonnet).toBeVisible();
    await sonnet.click();
    await expect(page.getByTestId("settings-saved")).toHaveText("Saved");
    await expect(page.getByTestId("difficulty-light-row")).toContainText(
      "anthropic/claude-sonnet-5.6",
    );

    await page.reload();
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("difficulty-light-row")).toContainText(
      "anthropic/claude-sonnet-5.6",
    );

    const persisted = await page.request.get("/api/settings");
    expect(persisted.ok()).toBe(true);
    const body = (await persisted.json()) as {
      difficultyModels?: { light?: string | null };
    };
    expect(body.difficultyModels?.light).toBe("anthropic/claude-sonnet-5.6");
  });
});
