import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";

async function shot(page: import("@playwright/test").Page, name: string) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

test.describe("mobile chat 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("sends five messages without locking the input and stays within width", async ({
    page,
  }) => {
    await page.goto("/");
    const input = page.getByLabel("Message");
    await expect(input).toBeEnabled();

    for (let i = 1; i <= 5; i += 1) {
      await input.fill(`rapid ping ${Date.now()} ${i}`);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(input).toBeEnabled();
    }

    await expect(page.getByText(/rapid ping/).first()).toBeVisible();
    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
    });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    await shot(page, "mobile_five_rapid_messages.png");
  });

  test("confirm card has 44px actions and approve runs to a result", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Draft a weekend packing list ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const approve = page.getByTestId("confirm-approve").last();
    await expect(approve).toBeVisible();
    for (const id of ["confirm-approve", "confirm-edit", "confirm-hold"]) {
      const box = await page.getByTestId(id).last().boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    await shot(page, "mobile_confirmation_card.png");
    await approve.click();
    await expect(page.getByTestId("result-card").last()).toBeVisible();
    await shot(page, "mobile_result_card.png");
  });

  test("recovers missed SSE updates after reconnect", async ({ page, request }) => {
    await page.goto("/");
    const first = `hello reconnect ${Date.now()}`;
    await page.getByLabel("Message").fill(first);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(first, { exact: true })).toBeVisible();

    await page.context().setOffline(true);
    const missed = `offline recovery ${Date.now()}`;
    const posted = await request.post("/api/messages", {
      headers: { "x-test-user-id": "tester", "content-type": "application/json" },
      data: { content: missed },
    });
    expect(posted.status()).toBe(202);
    await page.context().setOffline(false);
    await expect(page.getByText(missed, { exact: true })).toBeVisible();
    await shot(page, "mobile_sse_reconnect.png");
  });

  test("renders user and agent bubbles like a messenger chat", async ({ page }) => {
    await page.goto("/");
    const hello = `hello bubbles ${Date.now()}`;
    await page.getByLabel("Message").fill(hello);
    await page.getByRole("button", { name: "Send" }).click();

    const userBubble = page.getByTestId("chat-bubble-user").last();
    const agentBubble = page.getByTestId("chat-bubble-agent").last();
    await expect(userBubble).toBeVisible();
    await expect(userBubble).toContainText(hello);
    await expect(agentBubble).toBeVisible();

    const viewport = page.viewportSize();
    expect(viewport?.width).toBe(390);
    expect(viewport?.height).toBe(844);

    const userBox = await userBubble.boundingBox();
    const agentBox = await agentBubble.boundingBox();
    expect(userBox).toBeTruthy();
    expect(agentBox).toBeTruthy();

    const userRightGap = viewport!.width - (userBox!.x + userBox!.width);
    const userLeftGap = userBox!.x;
    expect(userRightGap).toBeLessThan(userLeftGap);

    const agentLeftGap = agentBox!.x;
    const agentRightGap = viewport!.width - (agentBox!.x + agentBox!.width);
    expect(agentLeftGap).toBeLessThan(agentRightGap);

    const backgrounds = await page.evaluate(() => {
      const user = document.querySelector('[data-testid="chat-bubble-user"]');
      const agent = document.querySelector('[data-testid="chat-bubble-agent"]');
      return {
        user: user ? getComputedStyle(user).backgroundColor : "",
        agent: agent ? getComputedStyle(agent).backgroundColor : "",
      };
    });
    expect(backgrounds.user).not.toEqual("");
    expect(backgrounds.agent).not.toEqual("");
    expect(backgrounds.user).not.toEqual(backgrounds.agent);

    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
    });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

    await expect(page.getByLabel("Message")).toBeEnabled();
    await shot(page, "mobile_chat_bubbles.png");
  });
});
