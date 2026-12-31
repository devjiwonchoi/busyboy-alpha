import { expect, test } from "@playwright/test";

test.describe("web search 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("asks a fresh-info question, shows search status, and cites a source", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.getByLabel("Message").fill("What is the latest stable Next.js version?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByTestId("chat-stream").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });

    await expect(page.getByTestId("web-search-status")).toHaveText("Searching the web…", {
      timeout: 45_000,
    });

    const reply = page.getByTestId("chat-bubble-agent").last();
    await expect(reply).toBeVisible({ timeout: 45_000 });
    await expect(reply).toContainText("Next.js");
    const source = reply.getByTestId("web-search-source-link");
    await expect(source).toBeVisible();
    await expect(source).toHaveAttribute("href", "https://nextjs.org/docs");
    await expect(
      page.getByTestId("confirmation-card").filter({
        hasText: "What is the latest stable Next.js version?",
      }),
    ).toHaveCount(0);
  });
});
