import { expect, test, type Page } from "./fixtures";

const PLAN_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000190000000c80802000000497720b5000002054944415478daedd4310d00000804b1778244b4e208150c244daae0864bf500bc100900c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c803b0b54bb90955ffcbe6d0000000049454e44ae426082",
  "hex",
);

async function sendPlanRequest(page: Page, goal: string) {
  await expect(page.getByLabel("Message")).toBeEnabled();
  await expect(page.getByTestId("attach-button")).toBeVisible();
  const file = {
    name: `plan-${Date.now()}.png`,
    mimeType: "image/png",
    buffer: PLAN_PNG,
  };
  await expect
    .poll(async () => {
      if ((await page.getByTestId("composer-attachment").count()) === 0) {
        await page.locator('input[type="file"]').setInputFiles(file);
      }
      return page.getByTestId("composer-attachment").getAttribute("data-status");
    })
    .toBe("ready");
  await page.getByLabel("Message").fill(goal);
  await page.getByRole("button", { name: "Send" }).click();
}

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

  test("decision card shows numbered options, Reply, and Skip", async ({ page, e2eUser }) => {
    await page.goto("/");
    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Edit" })).toHaveCount(1);
    await expect(card.getByTestId("connector-confirm-approve")).toHaveText("1. Approve");
    await expect(card.getByTestId("connector-confirm-edit")).toHaveText("2. Edit");
    await expect(card.getByTestId("decision-reply")).toBeVisible();
    await expect(card.getByTestId("decision-skip")).toBeVisible();
    await expect(card.getByTestId("connector-confirm-approve")).toHaveCount(1);
    await expect(card.getByTestId("connector-confirm-edit")).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Hold" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Request Edit" })).toHaveCount(0);
    await expect(card.getByTestId("decision-irreversible-note")).toHaveText(
      "Irreversible · Merges into main.",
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

  test("plan card shows the full contract and opens the task detail page", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a plan card contract ${Date.now()}`;
    await sendPlanRequest(page, goal);
    const card = page.getByTestId("confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByTestId("plan-card-open")).toBeVisible();
    await expect(card.getByTestId("task-contract-intention")).toContainText(goal);
    await expect(card.getByTestId("task-contract-end-state")).toContainText("It should");
    await expect(card.getByTestId("task-steps")).toContainText("Align the end state");
    await expect(card.getByTestId("task-steps")).toContainText("Carry out the work");
    await expect(card.getByTestId("task-steps")).toContainText(
      "Verify the result against the end state",
    );
    await expect(card.getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Approve" })).toBeVisible();
    await expect(card.getByText("View plan")).toHaveCount(0);

    const intention = (await card.getByTestId("task-contract-intention").innerText()).trim();
    const endState = (
      await card.getByTestId("task-contract-end-state").locator("li").allInnerTexts()
    )
      .map((line) => line.trim())
      .filter(Boolean);
    const steps = (await card.getByTestId("task-steps").locator("li").allInnerTexts())
      .map((line) => line.trim())
      .filter(Boolean);
    expect(intention).toContain(goal);
    expect(endState.length).toBeGreaterThan(0);
    expect(steps).toEqual([
      "Align the end state",
      "Carry out the work",
      "Verify the result against the end state",
    ]);

    await card.getByTestId("plan-card-open").click();
    await expect(page).toHaveURL(/\/tasks\//);
    const detail = page.getByTestId("task-detail");
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId("task-contract-intention")).toHaveText(intention);
    expect(
      (await detail.getByTestId("task-contract-end-state").locator("li").allInnerTexts()).map(
        (line) => line.trim(),
      ),
    ).toEqual(endState);
    expect(
      (await detail.getByTestId("task-steps").locator("li").allInnerTexts()).map((line) =>
        line.trim(),
      ),
    ).toEqual(steps);
  });

  test("approved plan card updates step progress live without reload", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a live plan card ${Date.now()} __BUSYBOY_SLOW_TASK__`;
    await sendPlanRequest(page, goal);
    const card = page.getByTestId("confirmation-card").last();
    await expect(card.getByTestId("confirm-approve")).toBeVisible({ timeout: 45_000 });
    await expect(card.locator('[data-step-state="pending"]')).toHaveCount(3);
    await card.getByTestId("confirm-approve").click();
    await expect(
      card.locator('[data-step-state="running"], [data-step-state="complete"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('[data-end-state="complete"]').first()).toBeVisible({
      timeout: 45_000,
    });
  });

  test.describe("disconnected GitHub recovery cards", () => {
    test.use({ githubConnected: false });

  test("exhausted recovery card and recovering status stay quiet until a decision", async ({
    page,
  }) => {
    await page.goto("/");
    const recovering = await page.request.post("/api/tasks/test-recovery-fixture", {
      headers: { "content-type": "application/json" },
      data: { recovering: true },
    });
    expect(recovering.ok()).toBe(true);
    const recoveringBody = (await recovering.json()) as { taskId: string };
    await page.reload();
    const status = page.getByTestId("recovering-status");
    await expect(status).toBeVisible({ timeout: 20_000 });
    await expect(status).toContainText("Recovering daily task summary");
    await expect(status.getByRole("button")).toHaveCount(0);
    const canceled = await page.request.post(
      `/api/tasks/${recoveringBody.taskId}/cancel`,
    );
    expect(canceled.ok()).toBe(true);

    const exhausted = await page.request.post("/api/tasks/test-recovery-fixture", {
      headers: { "content-type": "application/json" },
      data: {},
    });
    expect(exhausted.ok()).toBe(true);
    await page.reload();
    const card = page.getByTestId("recovery-decision-card").last();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("Connect GitHub?");
    await expect(card).not.toContainText(/Tried \d+ recovery option/);
    await expect(card).not.toContainText(/runner|checkout|branch reference/i);
    await expect(card.getByTestId("recovery-task-link")).toHaveAttribute(
      "href",
      /\/tasks\//,
    );
    await expect(card.getByTestId("recovery-confirm-approve")).toHaveText("1. Connect GitHub");
    await expect(card.getByRole("button", { name: "Change the plan" })).toHaveText("2. Change the plan");
    await expect(card.getByRole("button", { name: "Stop this task" })).toHaveText("3. Stop this task");
    await expect(card.getByTestId("decision-reply")).toBeVisible();
    await expect(card.getByTestId("decision-skip")).toBeVisible();
    await expect(card.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(card.getByTestId("recovery-confirm-approve")).toBeVisible();
    await card.getByTestId("recovery-confirm-approve").click();
    await expect(card.getByTestId("recovery-confirm-decided")).toHaveText("Approved", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("pinned-needs-you-strip")).toHaveCount(0);
  });

  test("pinned needs-you strip jumps to one card and lists several", async ({
    page,
  }) => {
    await page.goto("/");
    const first = await page.request.post("/api/tasks/test-recovery-fixture", {
      headers: { "content-type": "application/json" },
      data: {},
    });
    expect(first.ok()).toBe(true);
    await page.reload();
    const strip = page.getByTestId("pinned-needs-you-single");
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await expect(strip).toContainText("Connect GitHub");
    await strip.click();
    const card = page.getByTestId("recovery-decision-card");
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("data-highlighted", "true");

    const second = await page.request.post("/api/tasks/test-recovery-fixture", {
      headers: { "content-type": "application/json" },
      data: { extraPlan: true },
    });
    expect(second.ok()).toBe(true);
    await page.reload();
    const multi = page.getByTestId("pinned-needs-you-multi");
    await expect(multi).toBeVisible({ timeout: 20_000 });
    await expect(multi).toContainText("need you");
    await multi.click();
    const sheet = page.getByTestId("pinned-needs-you-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("pinned-needs-you-row").first()).toBeVisible();
    await sheet.getByTestId("pinned-needs-you-row").first().click();
    await expect(page.getByTestId("recovery-decision-card").first()).toHaveAttribute(
      "data-highlighted",
      "true",
    );

    await page.getByTestId("recovery-decision-card").last().getByTestId("recovery-confirm-approve").click();
    await expect(
      page.getByTestId("recovery-decision-card").last().getByTestId("recovery-confirm-decided"),
    ).toHaveText("Approved", { timeout: 20_000 });
  });
  });
});
