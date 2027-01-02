import { expect, test, type Page } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";

async function seedRecovery(
  page: Page,
  data: Record<string, unknown> = {},
) {
  const response = await page.request.post("/api/tasks/test-recovery-fixture", {
    headers: { "content-type": "application/json" },
    data,
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    taskId: string;
    messageId?: string;
    refNumber?: number;
  };
}

async function longPress(page: Page, locator: ReturnType<Page["getByTestId"]>) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
}

test.describe("tasks lifecycle isolated flows", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("skip dismisses an action card and Undo restores it", async ({ page }) => {
    await page.goto("/");
    await seedRecovery(page);
    await page.reload();
    const card = page.getByTestId("recovery-decision-card").last();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.getByRole("button", { name: "Change the plan" })).toBeVisible();
    await expect(card.getByTestId("recovery-confirm-approve")).toBeVisible();
    await expect(card.getByRole("button", { name: "Stop this task" })).toBeVisible();
    await expect(card.getByTestId("decision-reply")).toBeVisible();
    await expect(card.getByTestId("decision-skip")).toBeVisible();
    await expect(card.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await card.getByTestId("decision-skip").click();
    await expect(page.getByTestId("skip-undo-toast")).toBeVisible();
    await expect(card.getByTestId("decision-skip")).toHaveCount(0);
    await page.getByTestId("skip-undo").click();
    await expect(page.getByTestId("recovery-decision-card").last()).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByTestId("recovery-decision-card").last().getByTestId("recovery-confirm-approve"),
    ).toBeVisible();
  });

  test("skip removes the card from the composer queue and it stays gone after reload", async ({
    page,
  }) => {
    await page.goto("/");
    await seedRecovery(page);
    await page.reload();
    await expect(page.getByTestId("pinned-needs-you-strip")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByTestId("needs-you-skip").click();
    await expect(page.getByTestId("skip-undo-toast")).toBeVisible();
    await expect(page.getByTestId("pinned-needs-you-strip")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("recovery-decision-card")).toHaveCount(0);
    await expect(page.getByTestId("pinned-needs-you-single")).toHaveCount(0);
    await expect(page.getByTestId("pinned-needs-you-strip")).toHaveCount(0);
    const listed = await page.request.get("/api/tasks");
    const body = (await listed.json()) as { needsYou: unknown[]; awaiting: number };
    expect(body.awaiting).toBe(0);
    expect(body.needsYou).toHaveLength(0);
  });

  test("cancel keeps history and delete removes the task from lists", async ({
    page,
  }) => {
    await page.goto("/");
    const seeded = await seedRecovery(page);
    await page.goto("/tasks?view=all");
    const row = page.getByTestId("task-row").filter({ hasText: "Daily task" }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await longPress(page, row);
    await page.getByTestId("task-row-cancel").click();
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        const body = (await listed.json()) as {
          tasks: Array<{ id: string; status: string }>;
        };
        return body.tasks.find((task) => task.id === seeded.taskId)?.status;
      })
      .toBe("canceled");

    await page.goto("/tasks?view=all");
    await page.getByTestId("canceled-toggle").click();
    const canceled = page.getByTestId("task-row").filter({ hasText: "Daily task" }).first();
    await expect(canceled).toBeVisible({ timeout: 20_000 });
    await longPress(page, canceled);
    await page.getByTestId("task-row-delete").click();
    await expect(page.getByTestId("task-delete-confirm")).toBeVisible();
    await page.getByTestId("task-delete-confirm-button").click();
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        const body = (await listed.json()) as { tasks: Array<{ id: string }> };
        return body.tasks.some((task) => task.id === seeded.taskId);
      })
      .toBe(false);
  });

  test("dedupes GitHub cards and keeps banner, strip, and list counts aligned", async ({
    page,
  }) => {
    await page.goto("/");
    await seedRecovery(page, { duplicateCard: true });
    await seedRecovery(page, { extraPlan: true });
    await page.reload();
    await expect(page.getByTestId("pinned-needs-you-multi")).toBeVisible({
      timeout: 20_000,
    });
    const listed = await page.request.get("/api/tasks");
    const body = (await listed.json()) as {
      needsYou: Array<{ taskId: string | null }>;
      awaiting: number;
    };
    expect(body.awaiting).toBe(body.needsYou.length);
    const messages = await page.request.get("/api/messages");
    const chat = (await messages.json()) as {
      messages: Array<{
        kind: string;
        taskId?: string | null;
        payload?: { superseded?: boolean; decision?: string };
      }>;
    };
    const openGithub = chat.messages.filter(
      (row) =>
        row.kind === "confirmation" &&
        !row.payload?.decision &&
        row.payload?.superseded !== true,
    );
    expect(openGithub.length).toBe(body.needsYou.length);
    expect(openGithub.filter((row) => row.taskId).length).toBe(
      new Set(openGithub.map((row) => row.taskId).filter(Boolean)).size,
    );
    await expect(page.getByTestId("pinned-needs-you-multi")).toContainText(
      `${body.awaiting} need you`,
    );
    await page.goto("/tasks");
    await expect(page.getByTestId("pending-decision-banner")).toContainText(
      `${body.awaiting} decisions need you`,
    );
    await expect(page.getByTestId("needs-you-section").getByTestId("task-row")).toHaveCount(
      body.needsYou.length,
    );
  });

  test("repeat asks for one task leave exactly one open card", async ({ page }) => {
    await page.goto("/");
    const seeded = await seedRecovery(page, { duplicateCard: true });
    await page.reload();
    const listed = await page.request.get("/api/tasks");
    const body = (await listed.json()) as {
      needsYou: Array<{ taskId: string | null }>;
      awaiting: number;
    };
    expect(body.awaiting).toBe(1);
    expect(body.needsYou).toHaveLength(1);
    expect(body.needsYou[0]?.taskId).toBe(seeded.taskId);
    const messages = await page.request.get("/api/messages");
    const chat = (await messages.json()) as {
      messages: Array<{
        kind: string;
        taskId?: string | null;
        payload?: { superseded?: boolean; decision?: string };
      }>;
    };
    const open = chat.messages.filter(
      (row) =>
        row.kind === "confirmation" &&
        row.taskId === seeded.taskId &&
        !row.payload?.decision &&
        row.payload?.superseded !== true,
    );
    expect(open).toHaveLength(1);
    await expect(page.getByTestId("pinned-needs-you-single")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("recovery-decision-card")).toHaveCount(1);
  });

  test("a stale saved branch resets itself and asks for no decision", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const goal = `Write the GitHub App docs __BUSYBOY_STALE_BRANCH__ ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "GitHub App docs");
    await expect
      .poll(
        async () => {
          const listed = await page.request.get("/api/tasks");
          const body = (await listed.json()) as {
            tasks: Array<{ intention: string; status: string }>;
            awaiting: number;
          };
          return {
            status:
              body.tasks.find((row) => row.intention.includes(goal))?.status ?? "",
            awaiting: body.awaiting,
          };
        },
        { timeout: 60_000 },
      )
      .toMatchObject({ awaiting: 0 });
    const listed = await page.request.get("/api/tasks");
    const body = (await listed.json()) as {
      tasks: Array<{ intention: string; status: string }>;
      awaiting: number;
    };
    const task = body.tasks.find((row) => row.intention.includes(goal));
    expect(task?.status).toMatch(/done|ready_for_review|in_progress/);
    expect(task?.status).not.toBe("needs_you");
    expect(body.awaiting).toBe(0);
    await expect(page.getByTestId("recovery-decision-card")).toHaveCount(0);
    await expect(page.getByTestId("pinned-needs-you-strip")).toHaveCount(0);
  });

  test("jargon in a needs-you card is replaced with a plain question", async ({
    page,
  }) => {
    await page.goto("/");
    await seedRecovery(page, { jargonCard: true });
    await page.reload();
    const card = page.getByTestId("recovery-decision-card").last();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("Should I keep going with a smaller goal?");
    await expect(card).not.toContainText(/runner|checkout|branch reference|recovery options|Tried 14/i);
    await expect(card.getByTestId("recovery-confirm-approve")).toHaveText(
      "1. Keep going with a smaller goal",
    );
    await expect(card.getByRole("button", { name: "Change the plan" })).toHaveText(
      "2. Change the plan",
    );
    await expect(card.getByRole("button", { name: "Stop this task" })).toHaveText(
      "3. Stop this task",
    );
  });

  test("list rows use a short title instead of the raw intention", async ({
    page,
  }) => {
    await page.goto("/");
    const intention =
      "Open https://example.com in a browser, capture the homepage, and save a screenshot";
    await seedRecovery(page, { intention });
    const listed = await page.request.get("/api/tasks");
    const body = (await listed.json()) as {
      tasks: Array<{ intention: string; shortTitle?: string }>;
    };
    const task = body.tasks.find((row) => row.intention.includes("example.com"));
    expect(task?.shortTitle).toBeTruthy();
    expect(task?.shortTitle).not.toBe(task?.intention);
    expect(task!.shortTitle!.split(" ").length).toBeLessThanOrEqual(6);
    await page.goto("/tasks?view=all");
    const row = page.getByTestId("task-row").filter({ hasText: task!.shortTitle! }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).not.toContainText("https://example.com");
  });

  test.describe("disconnected GitHub labels", () => {
    test.use({ githubConnected: false });

    test("asks to Connect GitHub when disconnected and Reconnect GitHub when linked", async ({
      page,
    }) => {
      await page.goto("/");
      await seedRecovery(page);
      await page.reload();
      await expect(page.getByTestId("recovery-decision-card").last()).toContainText(
        "Connect GitHub?",
      );
      await expect(page.getByTestId("pinned-needs-you-single")).toContainText("Connect GitHub");

      await seedRecovery(page, { githubConnected: true });
      await page.reload();
      await expect(page.getByText("Reconnect GitHub?").last()).toBeVisible({
        timeout: 20_000,
      });
    });
  });

  test("unchecked end-state checks stay pending until a check runs", async ({
    page,
  }) => {
    await page.goto("/");
    const seeded = await seedRecovery(page);
    const detail = await page.request.get(`/api/tasks/${seeded.taskId}`);
    expect(detail.ok()).toBe(true);
    const body = (await detail.json()) as {
      task: {
        refNumber: number;
        shortTitle?: string;
        checks?: Array<{ status: string; checkedAt?: string | null }>;
      };
    };
    expect(body.task.checks?.length).toBeGreaterThan(0);
    expect(body.task.checks?.every((check) => check.status === "pending")).toBe(true);
    expect(body.task.checks?.every((check) => !check.checkedAt)).toBe(true);

    await page.goto(`/tasks/${body.task.refNumber}`);
    const checks = page.getByTestId("task-contract-end-state").locator("li");
    await expect(checks.first()).toBeVisible({ timeout: 20_000 });
    await expect(checks.first()).toHaveAttribute("data-check-status", "pending");
    await expect(checks.first().locator(".status-pending")).toBeVisible();
    await expect(checks.first().locator(".status-failed")).toHaveCount(0);
    await expect(page.getByTestId("task-detail-title")).toHaveText(
      body.task.shortTitle ?? "",
    );
  });

  test("a check that ran and failed shows the failed icon", async ({ page }) => {
    await page.goto("/");
    const seeded = await seedRecovery(page, { failedCheck: true });
    await page.goto(`/tasks/${seeded.refNumber}`);
    const failed = page
      .getByTestId("task-contract-end-state")
      .locator('li[data-check-status="fail"]');
    await expect(failed).toBeVisible({ timeout: 20_000 });
    await expect(failed.locator(".status-failed")).toBeVisible();
  });

  test("task detail overflow cancels without confirm and deletes after confirm", async ({
    page,
  }) => {
    await page.goto("/");
    const seeded = await seedRecovery(page, {
      intention:
        "Open https://example.com in a browser, capture the homepage, and save a screenshot",
    });
    const detail = await page.request.get(`/api/tasks/${seeded.taskId}`);
    const body = (await detail.json()) as {
      task: { refNumber: number; shortTitle?: string; intention: string };
    };
    await page.goto(`/tasks/${body.task.refNumber}`);
    const heading = page.getByTestId("task-detail-title");
    await expect(heading).toBeVisible({ timeout: 20_000 });
    await expect(heading).toHaveText(body.task.shortTitle ?? "");
    await expect(heading).toHaveText("Open in a browser");
    await expect(heading).not.toContainText("https://example.com");
    const clipped = await heading.evaluate((node) => {
      const style = getComputedStyle(node);
      return style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none";
    });
    expect(clipped).toBe(false);

    await page.getByTestId("task-detail-overflow").click();
    await page.getByTestId("task-detail-cancel").click();
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        const payload = (await listed.json()) as {
          tasks: Array<{ id: string; status: string }>;
        };
        return payload.tasks.find((task) => task.id === seeded.taskId)?.status;
      })
      .toBe("canceled");

    await page.getByTestId("task-detail-overflow").click();
    await page.getByTestId("task-detail-delete").click();
    await expect(page.getByTestId("task-detail-delete-confirm")).toBeVisible();
    await page.getByTestId("task-detail-delete-keep").click();
    await expect(page.getByTestId("task-detail")).toBeVisible();

    await page.getByTestId("task-detail-overflow").click();
    await page.getByTestId("task-detail-delete").click();
    await page.getByTestId("task-detail-delete-confirm-button").click();
    await expect(page).toHaveURL(/\/tasks\/?$/);
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        const payload = (await listed.json()) as { tasks: Array<{ id: string }> };
        return payload.tasks.some((task) => task.id === seeded.taskId);
      })
      .toBe(false);
  });
});
