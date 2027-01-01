import { expect, test } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";

test.describe("web search 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("asks a fresh-info question, shows search status, and cites a source inline", async ({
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
    const source = reply.getByRole("link", { name: "Next.js docs" });
    await expect(source).toBeVisible();
    await expect(source).toHaveAttribute("href", "https://nextjs.org/docs");
    await expect(reply.getByTestId("web-search-sources")).toHaveCount(0);
    await expect(reply).not.toContainText("Sources:");
    await expect(source).not.toHaveAttribute("href", /#\d+$/);
    await expect(source).not.toHaveText(/Banner Zone|title: Next|政治/);
    await expect(
      page.getByTestId("confirmation-card").filter({
        hasText: "What is the latest stable Next.js version?",
      }),
    ).toHaveCount(0);
  });

  test("renders inline search links and no separate Sources block", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("What is the latest stable Next.js version?");
    await page.getByRole("button", { name: "Send" }).click();
    const reply = page.getByTestId("chat-bubble-agent").last();
    await expect(reply).toBeVisible({ timeout: 45_000 });
    const source = reply.getByRole("link", { name: "Next.js docs" });
    await expect(source).toBeVisible();
    await expect(source).toHaveAttribute("href", "https://nextjs.org/docs");
    await expect(source).toHaveText("Next.js docs");
    await expect(page.getByTestId("web-search-sources")).toHaveCount(0);
    await expect(page.getByTestId("web-search-source-link")).toHaveCount(0);
    await expect(reply).not.toContainText(/^Sources:/);
  });

  test("answers with today's date from harness clock context", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("오늘 날짜가 뭐야?");
    await page.getByRole("button", { name: "Send" }).click();
    const reply = page.getByTestId("chat-bubble-agent").last();
    await expect(reply).toBeVisible({ timeout: 45_000 });
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    await expect(reply).toContainText(today);
  });

  test("resolves a stale Working on it row to a visible error", async ({ page }) => {
    const seeded = await page.request.post("/api/messages/test-stale-pending", {
      headers: { "x-test-user-id": "tester", "content-type": "application/json" },
      data: { content: "old unanswered question" },
    });
    expect(seeded.ok()).toBe(true);
    await page.goto("/");
    const error = page.getByTestId("chat-bubble-error").filter({
      hasText: "This reply stopped before it finished",
    });
    await expect(error).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("reply-status-row").filter({ hasText: "Working on it" })).toHaveCount(
      0,
    );
  });
});
