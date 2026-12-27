import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";

async function shot(
  page: import("@playwright/test").Page,
  name: string,
  options?: { fullPage?: boolean; scale?: "css" | "device" },
) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({
    path: path.join(artifacts, name),
    fullPage: options?.fullPage ?? true,
    scale: options?.scale,
  });
}

test.describe("mobile chat 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("router errors render a clearly marked error bubble with the real message", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("__BUSYBOY_FORCE_ROUTER_ERROR__");
    await page.getByRole("button", { name: "Send" }).click();

    const errorBubble = page.getByTestId("chat-bubble-error");
    await expect(errorBubble).toBeVisible();
    await expect(errorBubble).toContainText(/Error/);
    await expect(errorBubble).toContainText(/에러/);
    await expect(errorBubble).toContainText("GatewayAuthenticationError");
    await expect(errorBubble).toContainText("Forced router failure");
    await expect(errorBubble).toContainText("[redacted]");
    await expect(errorBubble).not.toContainText("sk-testsecretvalue");
    await expect(page.getByTestId("chat-bubble-agent")).toHaveCount(0);
    await shot(page, "mobile_error_bubble.png", { fullPage: false, scale: "css" });
  });

  test("안녕? gets a natural chat reply and no confirmation card", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("안녕?");
    await page.getByRole("button", { name: "Send" }).click();

    const userBubble = page.getByTestId("chat-bubble-user").filter({ hasText: "안녕?" });
    await expect(userBubble).toBeVisible();
    const agentBubble = page.getByTestId("chat-bubble-agent").last();
    await expect(agentBubble).toBeVisible();
    await expect(agentBubble).not.toHaveText("");
    await expect(agentBubble).toContainText(/[가-힣]/);
    await expect(page.getByTestId("confirm-approve")).toHaveCount(0);
    await expect(page.getByTestId("confirmation-card")).toHaveCount(0);
    await shot(page, "mobile_korean_greeting_chat.png", { fullPage: false, scale: "css" });
  });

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

  test("approved task completes end-to-end and renders its deliverable", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a launch checklist ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const approve = page.getByTestId("confirm-approve").last();
    await expect(approve).toBeVisible();
    await approve.click();

    const result = page.getByTestId("result-card").last();
    await expect(result).toBeVisible();
    await expect(result).toContainText("Result");
    await expect(result).toContainText(/Done\./);
    await expect(result).toContainText(/launch checklist/i);
    await expect(page.getByTestId("chat-bubble-error")).toHaveCount(0);
    await expect(page.getByLabel("Message")).toBeEnabled();
    await shot(page, "mobile_approved_task_deliverable.png");
  });

  test("targets the second task and completes Request Edit", async ({ page }) => {
    await page.goto("/");
    const stamp = Date.now();
    const packing = `Draft a weekend packing list pack${stamp}`;
    const login = `Write a login implementation plan login${stamp}`;

    await page.getByLabel("Message").fill(packing);
    await page.getByRole("button", { name: "Send" }).click();
    const packingCard = page
      .getByTestId("confirmation-card")
      .filter({ hasText: `pack${stamp}` });
    await expect(packingCard.getByTestId("confirm-approve")).toBeVisible();

    await page.getByLabel("Message").fill(login);
    await page.getByRole("button", { name: "Send" }).click();
    const loginCard = page
      .getByTestId("confirmation-card")
      .filter({ hasText: `login${stamp}` });
    await expect(loginCard.getByTestId("confirm-hold")).toBeVisible();

    await page.getByLabel("Message").fill(`hold the login${stamp} plan`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Held. The task will wait until you resume it.")).toBeVisible();
    await expect(packingCard.getByTestId("confirm-approve")).toBeVisible();
    await expect(loginCard.getByTestId("confirm-hold")).toHaveCount(0);

    await packingCard.getByTestId("confirm-edit").click();
    await expect(
      page.getByText("Send the change you want. I will update the end state and ask again."),
    ).toBeVisible();

    const revision = `Make pack${stamp} carry-on only`;
    await page.getByLabel("Message").fill(revision);
    await page.getByRole("button", { name: "Send" }).click();

    const revisedCard = page
      .getByTestId("confirmation-card")
      .filter({ hasText: /carry-on only/i })
      .last();
    await expect(revisedCard).toBeVisible();
    await expect(revisedCard.getByTestId("confirm-approve")).toBeVisible();
    await shot(page, "mobile_revised_confirmation.png");
    const resultsBefore = await page.getByTestId("result-card").count();
    const approvedBefore = await page.getByText("Approved. Work is starting.").count();
    await revisedCard.getByTestId("confirm-approve").click();
    await expect(page.getByTestId("result-card")).toHaveCount(resultsBefore + 1);
    await expect(page.getByText("Approved. Work is starting.")).toHaveCount(
      approvedBefore + 1,
    );
    await expect(
      page.getByTestId("result-card").last(),
    ).toContainText(/carry-on only/i);
    await shot(page, "mobile_multitask_edit_loop.png");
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
    const agentReply =
      "Hey, I'm here. Ask me anything, or send a goal and I'll turn it into an end state for you to confirm.";
    await page.getByLabel("Message").fill(hello);
    await page.getByRole("button", { name: "Send" }).click();

    const userBubble = page.getByTestId("chat-bubble-user").filter({ hasText: hello });
    await expect(userBubble).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(
          ({ helloText, replyText }) => {
            const user = [
              ...document.querySelectorAll('[data-testid="chat-bubble-user"]'),
            ].find((node) => node.textContent?.includes(helloText));
            const article = user?.closest("article");
            const next = article?.nextElementSibling;
            const agent = next?.querySelector('[data-testid="chat-bubble-agent"]');
            return Boolean(agent?.textContent?.includes(replyText));
          },
          { helloText: hello, replyText: agentReply },
        ),
      )
      .toBe(true);
    const agentBubble = page.getByTestId("chat-bubble-agent").last();
    await expect(agentBubble).toBeVisible();
    await expect(agentBubble).toContainText(agentReply);
    await expect(page.getByText("Compiling...")).toHaveCount(0);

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
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const stream = document.querySelector('[data-testid="chat-stream"]');
          const composer = document.querySelector("form");
          const bubbles = [
            ...document.querySelectorAll(
              '[data-testid="chat-bubble-user"], [data-testid="chat-bubble-agent"]',
            ),
          ];
          const last = bubbles.at(-1);
          if (!stream || !composer || !last) return false;
          const lastBox = last.getBoundingClientRect();
          const composerBox = composer.getBoundingClientRect();
          const atBottom =
            stream.scrollHeight - stream.scrollTop - stream.clientHeight <= 2;
          return atBottom && lastBox.bottom <= composerBox.top + 1;
        }),
      )
      .toBe(true);
    await shot(page, "mobile_chat_bubbles.png", { fullPage: false, scale: "css" });
  });
});
