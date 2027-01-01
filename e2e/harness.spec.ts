import { expect, test } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";

test.describe("main harness chat 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("starts a task from chat without a confirmation card", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    const goal = `Write a harness checklist ${Date.now()}`;
    const cardsBefore = await page.getByTestId("confirmation-card").count();
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("chat-bubble-user").filter({ hasText: goal })).toBeVisible();
    await expect(page.getByTestId("confirmation-card")).toHaveCount(cardsBefore);
    await expect(page.getByTestId("result-card").last()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByLabel("Message")).toBeEnabled();
  });

  test("asks a fresh-info question through the real chat flow and cites a source", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("What is the latest stable Next.js version?");
    await page.getByRole("button", { name: "Send" }).click();
    const reply = page.getByTestId("chat-bubble-agent").last();
    await expect(reply).toBeVisible({ timeout: 45_000 });
    const source = reply.getByRole("link", { name: "Next.js docs" });
    await expect(source).toHaveAttribute("href", "https://nextjs.org/docs");
    await expect(reply.getByTestId("web-search-sources")).toHaveCount(0);
  });

  test("queues a merge until the user approves the irreversible card", async ({ page }) => {
    await page.goto("/");
    await page
      .getByLabel("Message")
      .fill("Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main");
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible();
    const reply = page.getByTestId("chat-bubble-agent").last();
    await expect(reply).toContainText("Approve the merge card to continue.");
    await expect(reply.getByTestId("web-search-sources")).toHaveCount(0);
    await card.getByTestId("connector-confirm-hold").click();
    await expect(page.getByText("Held. The irreversible action will wait.")).toBeVisible();
  });
});
