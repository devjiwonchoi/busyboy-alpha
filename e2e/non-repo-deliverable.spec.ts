import { expect, test } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";

test.describe("non-repo chat deliverable 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("posts the full written note in chat for a non-repo task", async ({ page }) => {
    await page.goto("/");
    const stamp = Date.now();
    const goal = `Write a weekend packing list note${stamp}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, `note${stamp}`);

    const result = page.getByTestId("result-card").last();
    await expect(result).toBeVisible({ timeout: 45_000 });
    await expect(result).toContainText("The requested work is finished.");
    await expect(result).toContainText(`Written result for`);
    await expect(result).toContainText(`note${stamp}`);
    await expect(result).toContainText("The full note is in this chat message.");
  });
});
