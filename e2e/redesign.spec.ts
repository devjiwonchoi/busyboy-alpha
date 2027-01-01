import { expect, test, type Page } from "./fixtures";

async function longPress(page: Page, locator: ReturnType<Page["getByTestId"]>) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(550);
  await page.mouse.up();
}

test.describe("chat redesign isolated flows", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("bottom nav switches Chat and Tasks and the settings gear opens Settings", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    await expect(page.getByTestId("nav-chat")).toHaveAttribute("aria-label", "Chat");
    await expect(page.getByTestId("nav-tasks")).toHaveAttribute("aria-label", "Tasks");
    await expect(page.getByTestId("nav-chat")).not.toContainText("Chat");
    await expect(page.getByTestId("app-drawer")).toHaveCount(0);

    await page.getByTestId("nav-tasks").click();
    await expect(page).toHaveURL(/\/tasks/);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByLabel("Message")).toHaveCount(0);
    await expect(page.getByTestId("bottom-nav")).toBeVisible();

    await page.getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByLabel("Message")).toBeVisible();

    await page.getByTestId("settings-link").click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-memory-link")).toBeVisible();
    await expect(page.getByTestId("settings-usage-link")).toBeVisible();
  });

  test("decision card has exactly Approve and Edit", async ({ page, e2eUser }) => {
    await page.goto("/");
    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Edit" })).toHaveCount(1);
    await expect(card.getByRole("button")).toHaveCount(2);
    await expect(card.getByRole("button", { name: "Hold" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Request Edit" })).toHaveCount(0);
    await expect(card.getByTestId("decision-irreversible-note")).toHaveText(
      "This can't be undone",
    );
    await expect(card.getByTestId("merge-pr-link")).toBeVisible();
    await expect(card.getByTestId("merge-pr-link")).toHaveAttribute(
      "href",
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/22",
    );

    const listed = await page.request.get("/api/messages", {
      headers: e2eUser.headers,
    });
    expect(listed.ok()).toBe(true);
  });

  test("Edit quotes the decision card and the sent reply keeps the quote", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main edit ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card.getByRole("button", { name: "Edit" })).toBeVisible({
      timeout: 45_000,
    });
    await card.getByRole("button", { name: "Edit" }).click();
    await expect(card.getByTestId("connector-confirm-decided")).toHaveText(
      "Edit requested",
    );
    const chip = page.getByTestId("reply-chip");
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("Replying to BusyBoy");

    const revision = `Make it shorter ${Date.now()}`;
    await page.getByLabel("Message").fill(revision);
    await page.getByRole("button", { name: "Send" }).click();
    const sent = page.getByTestId("chat-bubble-user").filter({ hasText: revision });
    await expect(sent).toBeVisible();
    await expect(sent.getByTestId("message-quote")).toBeVisible();
    await expect(sent.getByTestId("message-quote")).toContainText("BusyBoy");
  });

  test("Reply on an arbitrary bubble quotes that message", async ({ page }) => {
    await page.goto("/");
    const first = `hello redesign ${Date.now()}`;
    await page.getByLabel("Message").fill(first);
    await page.getByRole("button", { name: "Send" }).click();
    const userBubble = page.getByTestId("chat-bubble-user").filter({ hasText: first });
    await expect(userBubble).toBeVisible();
    await expect(page.getByTestId("chat-bubble-agent").last()).toBeVisible({
      timeout: 45_000,
    });

    await longPress(page, userBubble);
    await userBubble.getByTestId("message-reply").click();
    const chip = page.getByTestId("reply-chip");
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("Replying to You");
    await expect(chip).toContainText(first.slice(0, 12));

    const follow = `follow up ${Date.now()}`;
    await page.getByLabel("Message").fill(follow);
    await page.getByRole("button", { name: "Send" }).click();
    const sent = page.getByTestId("chat-bubble-user").filter({ hasText: follow });
    await expect(sent.getByTestId("message-quote")).toBeVisible();
    await expect(sent.getByTestId("message-quote")).toContainText("You");
  });
});
