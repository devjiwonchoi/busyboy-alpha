import { expect, test } from "./fixtures";

test.describe("stale reply recovery 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows a visible error with a recovery action for an unanswered turn", async ({
    page,
  }) => {
    const seeded = await page.request.post("/api/messages/test-stale-pending", {
      data: { content: "old unanswered question" },
    });
    expect(seeded.ok()).toBeTruthy();

    await page.goto("/");
    await expect(
      page.getByText("This reply stopped before it finished. Send the message again."),
    ).toBeVisible();
  });
});
