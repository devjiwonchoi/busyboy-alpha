import { expect, test } from "./fixtures";
import { expandDoneGroups, expectTaskRow } from "./tasks-list";
import fs from "node:fs";
import path from "node:path";
import { beginTaskApproval, waitForTaskAndApprove } from "./approve-pending";
import {
  openMemory,
  openModelSettings,
  openOverview,
  openSettings,
  openUsage,
} from "./nav";

const artifacts = "/opt/cursor/artifacts";

const testApiHeaders = {
  "Cache-Control": "no-cache",
};

async function listTasks(page: import("@playwright/test").Page) {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, {
    headers: testApiHeaders,
  });
  expect(listed.ok()).toBe(true);
  return (await listed.json()) as {
    tasks: Array<{ id: string; intention: string; status: string; refNumber: number }>;
  };
}

async function holdTasksMatching(
  page: import("@playwright/test").Page,
  needle: string,
) {
  const payload = await listTasks(page);
  for (const task of payload.tasks) {
    if (!task.intention.includes(needle)) continue;
    if (
      task.status !== "needs_you" &&
      task.status !== "in_progress" &&
      task.status !== "failed"
    ) {
      continue;
    }
    const held = await page.request.post(`/api/tasks/${task.id}/confirm`, {
      headers: testApiHeaders,
      data: { action: "hold" },
    });
    expect(held.ok()).toBe(true);
  }
}

async function openChat(page: import("@playwright/test").Page) {
  await page.goto("/");
  await expect(page.getByLabel("Message")).toBeVisible();
  await expect(page.getByTestId("chat-stream")).toBeVisible();
  const listed = await page.request.get("/api/messages", {
    headers: testApiHeaders,
  });
  expect(listed.ok()).toBe(true);
  const payload = (await listed.json()) as { messages?: unknown[] };
  if ((payload.messages ?? []).length > 0) {
    await expect(
      page
        .getByTestId("chat-bubble-user")
        .or(page.getByTestId("chat-bubble-agent"))
        .or(page.getByTestId("chat-bubble-error"))
        .or(page.getByTestId("confirmation-card"))
        .or(page.getByTestId("result-card"))
        .first(),
    ).toBeVisible();
  }
}

async function shot(
  page: import("@playwright/test").Page,
  name: string,
  options?: { fullPage?: boolean; scale?: "css" | "device" },
) {
  const shotOptions = {
    fullPage: options?.fullPage ?? true,
    scale: options?.scale,
  } as const;
  await page
    .addStyleTag({ content: "nextjs-portal{display:none!important}" })
    .catch(() => undefined);
  try {
    fs.mkdirSync(artifacts, { recursive: true });
    await page.screenshot({
      path: path.join(artifacts, name),
      ...shotOptions,
    });
  } catch {
    fs.mkdirSync("test-results", { recursive: true });
    await page.screenshot({
      path: path.join("test-results", name),
      ...shotOptions,
    });
  }
}

test.describe("mobile chat 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("router errors render a clearly marked error bubble with the real message", async ({
    page,
  }) => {
    await openChat(page);
    const agentBubblesBefore = await page.getByTestId("chat-bubble-agent").count();
    await page.getByLabel("Message").fill("__BUSYBOY_FORCE_ROUTER_ERROR__");
    await page.getByRole("button", { name: "Send" }).click();

    const errorBubble = page
      .getByTestId("chat-bubble-error")
      .filter({ hasText: "GatewayAuthenticationError" });
    await expect(errorBubble).toBeVisible({ timeout: 45_000 });
    await expect(errorBubble.getByText("Error", { exact: true })).toBeVisible();
    await expect(errorBubble).toContainText("GatewayAuthenticationError");
    await expect(errorBubble).toContainText("Forced router failure");
    await expect(errorBubble).toContainText("[redacted]");
    await expect(errorBubble).not.toContainText("sk-testsecretvalue");
    await expect(page.getByTestId("chat-bubble-agent")).toHaveCount(agentBubblesBefore);
    await shot(page, "mobile_error_bubble.png", { fullPage: false, scale: "css" });
  });

  test("안녕? gets a natural chat reply and no confirmation card", async ({
    page,
  }) => {
    await openChat(page);
    const cardsBefore = await page.getByTestId("connector-confirmation-card").count();
    const approveBefore = await page.getByTestId("connector-confirm-approve").count();
    await page.getByLabel("Message").fill("안녕?");
    await page.getByRole("button", { name: "Send" }).click();

    const userBubble = page.getByTestId("chat-bubble-user").filter({ hasText: "안녕?" });
    await expect(userBubble).toBeVisible();
    const agentBubble = page.getByTestId("chat-bubble-agent").last();
    await expect(agentBubble).toBeVisible();
    await expect(agentBubble).not.toHaveText("");
    await expect(agentBubble).toContainText(/[가-힣]/);
    await expect(page.getByTestId("connector-confirm-approve")).toHaveCount(approveBefore);
    await expect(page.getByTestId("connector-confirmation-card")).toHaveCount(cardsBefore);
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
    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const approve = page.getByTestId("connector-confirm-approve").last();
    await expect(approve).toBeVisible({ timeout: 45_000 });
    for (const id of ["connector-confirm-approve", "connector-confirm-edit"]) {
      const box = await page.getByTestId(id).last().boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    await shot(page, "mobile_confirmation_card.png");
    await approve.click();
    await expect(page.getByText("Merged the pull request into main.")).toBeVisible();
    await shot(page, "mobile_result_card.png");
  });

  test("plan card shows Approved immediately after Approve", async ({ page }) => {
    await page.goto("/");
    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main decided ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible({ timeout: 45_000 });
    await card.getByTestId("connector-confirm-approve").click();
    await expect(card.getByTestId("connector-confirm-approve")).toHaveCount(0);
    await expect(page.getByText("Merged the pull request into main.").last()).toBeVisible();
    await shot(page, "mobile_approve_card_immediate.png", { fullPage: false, scale: "css" });
  });

  test("approved plan card stays decided after reload and approve is idempotent", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a decided launch checklist ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);

    await expect(page.getByTestId("result-card").last()).toBeVisible({ timeout: 45_000 });

    await page.reload();
    await expect(page.getByTestId("result-card").last()).toBeVisible();

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ id: string; intention: string; status: string }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task).toBeTruthy();
    const resultsBefore = await page.getByTestId("result-card").count();
    const approvedBefore = await page.getByText("Approved. Work is starting.").count();
    const second = await page.request.post(`/api/tasks/${task!.id}/confirm`, {
      data: { action: "approve" },
    });
    expect(second.ok()).toBe(true);
    await expect(page.getByTestId("result-card")).toHaveCount(resultsBefore);
    await expect(page.getByText("Approved. Work is starting.")).toHaveCount(
      approvedBefore,
    );
    await shot(page, "mobile_approved_card_reload.png", { fullPage: false, scale: "css" });
  });

  test("runtime worker failure stays visible and ends in one needs-you action", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const goal = `Write a failing report __BUSYBOY_FORCE_WORKER_ERROR__ ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "failing report");
    const errorBubble = page
      .getByTestId("chat-bubble-error")
      .filter({ hasText: "The task could not be finished." });
    await expect(errorBubble.first()).toBeVisible({ timeout: 45_000 });
    await expect(errorBubble.first()).toContainText(/Error/);
    await expect(errorBubble.first()).not.toContainText("Forced worker failure");
    await expect(page.getByTestId("chat-task-retry")).toHaveCount(0);

    await expect
      .poll(
        async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        },
        { timeout: 60_000 },
      )
      .toBe("needs_you");

    const listed = await listTasks(page);
    const task = listed.tasks.find((row) => row.intention.includes(goal));
    expect(task?.status).not.toBe("canceled");

    try {
      await page.goto(`/tasks/${task!.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await page.getByTestId("task-more-toggle").click();
      await page.getByTestId("task-work-log-toggle").click();
      await expect(page.getByTestId("task-deliverable")).toContainText(
        "Forced worker failure",
      );
      await expect(page.getByTestId("task-retry")).toHaveCount(0);
      await page.goto("/");
      await expect(page.getByTestId("recovery-decision-card").last()).toBeVisible();
      await shot(page, "mobile_worker_failure_needs_you.png", { fullPage: false, scale: "css" });
    } finally {
      await holdTasksMatching(page, goal);
    }
  });

  test("stalled in-progress work recovers on its own and clears Writing code", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openChat(page);
    const goal = `Write a stalled draft ${Date.now()} __BUSYBOY_STALL_TASK__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "stalled draft");

    await expect
      .poll(
        async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        },
        { timeout: 12_000 },
      )
      .toMatch(/in_progress|done|ready_for_review/);

    await expect
      .poll(
        async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        },
        { timeout: 60_000 },
      )
      .toMatch(/done|ready_for_review/);

    await expect(page.getByText("Writing code")).toHaveCount(0);
    await expect(page.getByTestId("chat-task-retry")).toHaveCount(0);

    const listed = await listTasks(page);
    const task = listed.tasks.find((row) => row.intention.includes(goal));
    try {
      await page.goto(`/tasks/${task!.refNumber}`);
      await expect(page.getByTestId("task-status")).not.toHaveText("Failed");
      await expect(page.getByTestId("task-retry")).toHaveCount(0);
    } finally {
      await holdTasksMatching(page, goal);
    }
  });

  test("exhausted stall recovery asks for one needs-you action", async ({ page }) => {
    test.setTimeout(180_000);
    await openChat(page);
    const goal = `Write a stuck draft ${Date.now()} __BUSYBOY_STALL_EXHAUST__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "stuck draft");

    await expect
      .poll(
        async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        },
        { timeout: 120_000 },
      )
      .toBe("needs_you");

    await expect(page.getByText("Writing code")).toHaveCount(0);
    await expect(page.getByTestId("chat-task-retry")).toHaveCount(0);
    await expect(page.getByTestId("recovery-decision-card").last()).toBeVisible();

    const listed = await listTasks(page);
    const task = listed.tasks.find((row) => row.intention.includes(goal));
    try {
      await holdTasksMatching(page, goal);
    } finally {
      expect(task?.status).toBe("needs_you");
    }
  });

  test("fresh Needs You plans do not show Retry on task detail", async ({ page }) => {
    await page.goto("/");
    const goal = `Write a waiting checklist ${Date.now()} __BUSYBOY_SLOW_TASK__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await beginTaskApproval(page, "waiting checklist");
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        return payload.tasks.find((row) => row.intention.includes("waiting checklist"))?.status ?? "";
      }, { timeout: 45_000 })
      .toBe("in_progress");
    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; refNumber: number; status: string }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes("waiting checklist"));
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    try {
      await expect(page.getByTestId("task-retry")).toHaveCount(0);
    } finally {
      await holdTasksMatching(page, "waiting checklist");
    }
  });

  test("approved card stays decided while a new plan is generated", async ({
    page,
  }) => {
    await page.goto("/");
    const first = `Write a decided first checklist ${Date.now()}`;
    await page.getByLabel("Message").fill(first);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, first);
    await expect(page.getByTestId("result-card").last()).toBeVisible({ timeout: 45_000 });
    const firstResult = page.getByTestId("result-card").last();

    const second = `Write a slow generated plan ${Date.now()} __BUSYBOY_SLOW_PLAN__`;
    try {
      await page.getByLabel("Message").fill(second);
      await page.getByRole("button", { name: "Send" }).click();
      await waitForTaskAndApprove(page, second);
      await expect(firstResult).toBeVisible();
      await expect(page.getByTestId("result-card").last()).toBeVisible({ timeout: 45_000 });
      await page.reload();
      await expect(page.getByTestId("result-card").first()).toBeVisible();
      await shot(page, "mobile_decided_card_during_plan.png", { fullPage: false, scale: "css" });
    } finally {
      await holdTasksMatching(page, second);
    }
  });

  test("published pull request URL is posted in chat and on the task result", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a GitHub App env vars note ${Date.now()} __BUSYBOY_PR_RESULT__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    let taskId = "";
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        const created = payload.tasks.find((row) => row.intention.includes(goal));
        taskId = created?.id ?? "";
        return taskId;
      }, { timeout: 45_000 })
      .not.toBe("");
    const result = page
      .locator(`[data-testid="result-card"][data-task-id="${taskId}"]`)
      .filter({ hasText: "The pull request is ready for review." });
    await expect(result).toContainText("The pull request is ready for review.", {
      timeout: 45_000,
    });
    await expect(
      page
        .locator(`[data-testid="result-card"][data-task-id="${taskId}"]`)
        .filter({ hasText: "The pull request is open." })
        .getByTestId("pr-link"),
    ).toBeVisible();
    const prLink = result.getByTestId("pr-link");
    await expect(prLink).toHaveAttribute(
      "href",
      /https:\/\/github\.com\/devjiwonchoi\/busyboy-alpha\/pull\/\d+$/,
    );
    const publishedPrUrl = await prLink.getAttribute("href");
    expect(publishedPrUrl).toMatch(
      /https:\/\/github\.com\/devjiwonchoi\/busyboy-alpha\/pull\/\d+$/,
    );
    await expect(prLink).toHaveText(/PR #\d+/);
    await expect(prLink).toBeVisible();
    await expect(result).not.toContainText("README.md");
    await expect(result).not.toContainText("Commands run:");
    await expect(result).not.toContainText("files changed");
    await expect(result).not.toContainText("Sandbox run finished");
    const chatLines = ((await result.innerText()) ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && line !== "Result");
    expect(chatLines.length).toBeLessThanOrEqual(3);
    await shot(page, "mobile_pr_url_chat.png", { fullPage: false, scale: "css" });

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; refNumber: number; result: string | null }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task?.result).toMatch(
      /https:\/\/github\.com\/devjiwonchoi\/busyboy-alpha\/pull\/\d+/,
    );
    expect(task?.result).toContain("Changed files:");
    expect(task?.result).toContain("README.md");
    expect(task?.result).toContain("Commands run:");
    await page.goto(`/tasks/${task!.refNumber}`);
    await page.getByTestId("task-more-toggle").click();
    await expect(page.getByTestId("task-work-log")).toBeVisible();
    await page.getByTestId("task-work-log-toggle").click();
    await expect(page.getByTestId("task-deliverable").getByTestId("pr-link")).toBeVisible();
    await expect(page.getByTestId("task-deliverable")).toContainText("README.md");
    await expect(page.getByTestId("task-deliverable")).toContainText("Commands run:");

    await page.goto("/");
    await page.getByLabel("Message").fill(`#${task!.refNumber} status`);
    await page.getByRole("button", { name: "Send" }).click();
    const statusReply = page.getByTestId("chat-bubble-agent").last();
    await expect(statusReply).toBeVisible({ timeout: 45_000 });
    await expect(statusReply).toContainText(`#${task!.refNumber}`);
    await expect(statusReply).toContainText(
      /PR is open\.|PR was merged\.|PR was closed without merging\.|Couldn’t verify the PR status on GitHub\./,
    );
    await expect(statusReply.getByTestId("pr-link")).toHaveAttribute(
      "href",
      publishedPrUrl!,
    );
    const afterStatus = await listTasks(page);
    expect(
      afterStatus.tasks.filter((row) => row.intention.includes(goal)),
    ).toHaveLength(1);
  });

  test("local runtime does not run a browser verification tool", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a browser fixture check ${Date.now()} __BUSYBOY_BROWSER_RESULT__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    const result = page.getByTestId("result-card").last();
    await expect(result).toBeVisible({ timeout: 45_000 });

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; refNumber: number }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task).toBeTruthy();
    await page.goto(`/tasks/${task!.refNumber}`);
    await page.getByTestId("task-more-toggle").click();
    await page.getByTestId("task-work-log-toggle").click();
    await expect(page.getByTestId("task-work-log")).not.toContainText("browser_open");
    await expect(page.getByTestId("task-work-log")).not.toContainText("browser_screenshot");
  });

  test("screenshot evidence appears on the result card and task detail", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a homepage visual check ${Date.now()} __BUSYBOY_SCREENSHOT_RESULT__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    const result = page.getByTestId("result-card").last();
    await expect(result).toBeVisible({ timeout: 45_000 });
    await expect(result.getByTestId("result-screenshot")).toBeVisible();
    const chatThumb = result.getByTestId("attachment-image").locator("img");
    await expect(chatThumb).toBeVisible();
    await expect
      .poll(async () => chatThumb.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBe(400);
    await expect(result).not.toContainText("Commands run:");
    await shot(page, "mobile_screenshot_result.png", { fullPage: false, scale: "css" });

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; refNumber: number }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task).toBeTruthy();
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-screenshots")).toBeVisible();
    await expect(page.getByTestId("task-screenshots")).toContainText("Screenshots");
    const detailThumb = page
      .getByTestId("task-screenshots")
      .getByTestId("attachment-image")
      .locator("img");
    await expect(detailThumb).toBeVisible();
    await expect
      .poll(async () => detailThumb.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBe(400);

    const detail = await page.request.get(`/api/tasks/${task!.refNumber}`);
    expect(detail.ok()).toBe(true);
    const body = (await detail.json()) as {
      task: { screenshots?: Array<{ id: string }> };
    };
    const shotId = body.task.screenshots?.[0]?.id;
    expect(shotId).toBeTruthy();
    const owner = await page.request.get(`/api/attachments/${shotId}`);
    expect(owner.ok()).toBe(true);
    const stranger = await page.request.get(`/api/attachments/${shotId}`, {
      headers: { "x-test-user-id": "other" },
    });
    expect(stranger.status()).toBe(404);
  });

  test("approved task completes end-to-end and renders its deliverable", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Write a launch checklist ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: goal }),
    ).toBeVisible();

    const result = page.getByTestId("result-card").last();
    await expect(result).toBeVisible({ timeout: 45_000 });
    await expect(result).toContainText("Result");
    await expect(result).toContainText("The requested work is finished.");
    await expect(result).not.toContainText("Commands run:");
    await expect(result).not.toContainText("Sandbox run finished");
    await expect(page.getByLabel("Message")).toBeEnabled();
    await shot(page, "mobile_approved_task_deliverable.png");
  });

  test("targets the second task and completes Request Edit", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    const stamp = Date.now();
    const packing = `Draft a weekend packing list pack${stamp} __BUSYBOY_SLOW_TASK__`;
    const login = `Write a login implementation plan login${stamp} __BUSYBOY_SLOW_TASK__`;

    try {
      await page.getByLabel("Message").fill(packing);
      await page.getByRole("button", { name: "Send" }).click();
      await waitForTaskAndApprove(page, `pack${stamp}`);
      await expect(
        page.getByTestId("chat-bubble-user").filter({ hasText: `pack${stamp}` }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.some((row) => row.intention.includes(`pack${stamp}`));
        }, { timeout: 45_000 })
        .toBe(true);

      await page.getByLabel("Message").fill(login);
      await page.getByRole("button", { name: "Send" }).click();
      await waitForTaskAndApprove(page, `login${stamp}`);
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.some((row) => row.intention.includes(`login${stamp}`));
        }, { timeout: 45_000 })
        .toBe(true);

      await page.getByLabel("Message").fill(`hold the login${stamp} plan`);
      await page.getByRole("button", { name: "Send" }).click();
      const heldAfterLogin = page.getByText("Held. The task will wait until you resume it.");
      await expect(heldAfterLogin.first()).toBeVisible();
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(`login${stamp}`))?.status ?? "";
        })
        .toBe("todo");

      const revision = `Make pack${stamp} carry-on only`;
      await page.getByLabel("Message").fill(revision);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByTestId("chat-bubble-agent").last()).toContainText(/Updated|carry-on|finished/i, {
        timeout: 45_000,
      });
      await shot(page, "mobile_revised_confirmation.png");
      await shot(page, "mobile_multitask_edit_loop.png");
    } finally {
      await holdTasksMatching(page, `pack${stamp}`);
      await holdTasksMatching(page, `login${stamp}`);
    }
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
      headers: { "Cache-Control": "no-cache", "content-type": "application/json" },
      data: { content: missed },
    });
    expect(posted.status()).toBe(202);
    await page.context().setOffline(false);
    await expect(page.getByText(missed, { exact: true })).toBeVisible();
    await shot(page, "mobile_sse_reconnect.png");
  });

  test("open SSE that delivers nothing still shows the reply", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      class SilentEventSource {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSED = 2;
        url: string;
        readyState = 0;
        withCredentials = false;
        onopen: ((event: Event) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        onmessage: ((event: MessageEvent) => void) | null = null;
        constructor(url: string) {
          this.url = String(url);
          queueMicrotask(() => {
            this.readyState = SilentEventSource.OPEN;
            this.onopen?.(new Event("open"));
          });
        }
        addEventListener() {}
        removeEventListener() {}
        close() {
          this.readyState = SilentEventSource.CLOSED;
        }
        dispatchEvent() {
          return false;
        }
      }
      window.EventSource = SilentEventSource as unknown as typeof EventSource;
    });

    await page.goto("/");
    const text = `silent sse reply ${Date.now()}`;
    await page.getByLabel("Message").fill(text);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expect(page.getByTestId("chat-bubble-agent").last()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("reconnects SSE after an empty chat fills in only through polling", async ({
    page,
  }) => {
    let allowEvents = false;
    let eventCalls = 0;
    await page.route("**/api/events**", async (route) => {
      eventCalls += 1;
      if (!allowEvents) {
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await expect(page.getByTestId("chat-bubble-user")).toHaveCount(0);

    const first = `empty poll first ${Date.now()}`;
    const posted = await page.request.post("/api/messages", {
      headers: { "Cache-Control": "no-cache", "content-type": "application/json" },
      data: { content: first },
    });
    expect(posted.status()).toBe(202);
    await expect(page.getByText(first, { exact: true })).toBeVisible({
      timeout: 20_000,
    });

    allowEvents = true;
    const eventsBeforeReconnect = eventCalls;
    await expect
      .poll(() => eventCalls, { timeout: 20_000 })
      .toBeGreaterThan(eventsBeforeReconnect);

    const second = `empty poll second ${Date.now()}`;
    const postedAgain = await page.request.post("/api/messages", {
      headers: { "Cache-Control": "no-cache", "content-type": "application/json" },
      data: { content: second },
    });
    expect(postedAgain.status()).toBe(202);
    await expect(page.getByText(second, { exact: true })).toBeVisible({
      timeout: 8_000,
    });
  });

  test("does not poll the heavy task and project lists while a reply is open", async ({
    page,
  }) => {
    let taskListGets = 0;
    let projectListGets = 0;
    page.on("request", (request) => {
      if (request.method() !== "GET") return;
      const path = new URL(request.url()).pathname;
      if (path === "/api/tasks") taskListGets += 1;
      if (path === "/api/projects") projectListGets += 1;
    });

    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await expect.poll(() => taskListGets, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect.poll(() => projectListGets, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect
      .poll(async () => {
        const tasks = taskListGets;
        const projects = projectListGets;
        await page.waitForTimeout(400);
        return taskListGets === tasks && projectListGets === projects;
      })
      .toBe(true);
    const tasksAfterLoad = taskListGets;
    const projectsAfterLoad = projectListGets;

    const goal = `open reply poll ${Date.now()} __BUSYBOY_SLOW_TASK__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(goal, { exact: true })).toBeVisible();
    await expect(page.getByTestId("reply-status-row")).toBeVisible();
    await page.waitForTimeout(3_000);

    expect(taskListGets).toBe(tasksAfterLoad);
    expect(projectListGets).toBe(projectsAfterLoad);
  });

  test("keeps a just-sent message when chat history returns late", async ({
    page,
  }) => {
    await page.route("**/api/messages", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      // Snapshot the body before the delay. A remount or service-worker claim
      // can abort the in-flight request and dispose a live route.fetch() response.
      let status = 200;
      let headers: Record<string, string> = {};
      let body = '{"messages":[]}';
      try {
        const response = await route.fetch();
        status = response.status();
        headers = response.headers();
        body = await response.text();
      } catch {
        await route.abort().catch(() => undefined);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await route.fulfill({ status, headers, body });
      } catch {
        // The delayed request was aborted; a later history load still completes.
      }
    });

    const first = `hello reconnect ${Date.now()}`;
    const history = page.waitForResponse(
      (response) =>
        response.url().includes("/api/messages") &&
        response.request().method() === "GET",
    );
    await page.goto("/");
    await page.getByLabel("Message").fill(first);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: first }),
    ).toBeVisible();
    await history;
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: first }),
    ).toBeVisible();
    await expect(page.getByText(first, { exact: true })).toBeVisible();
  });

  test("assistant markdown renders formatting and does not execute HTML", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill("__BUSYBOY_MARKDOWN_CHAT__");
    await page.getByRole("button", { name: "Send" }).click();

    const bubble = page
      .getByTestId("chat-bubble-agent")
      .filter({ hasText: "bold" });
    await expect(bubble).toBeVisible();
    await expect(bubble.locator("strong")).toContainText("bold");
    await expect(bubble.locator("code").filter({ hasText: /^code$/ })).toBeVisible();
    await expect(bubble.locator("li")).toHaveCount(2);
    await expect(bubble.locator("li").nth(0)).toContainText("first item");
    await expect(bubble.locator("li").nth(1)).toContainText("second item");

    const codeBlock = bubble.locator('[data-streamdown="code-block"]');
    await expect(codeBlock).toBeVisible();
    await expect(codeBlock).toContainText("const answer");
    await expect
      .poll(async () => codeBlock.locator("span[style]").count())
      .toBeGreaterThan(0);
    await expect(
      codeBlock.getByRole("button", { name: /copy/i }),
    ).toBeVisible();

    await expect(bubble.locator("script")).toHaveCount(0);
    await expect(bubble.locator("img")).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __busyboyXss?: boolean }).__busyboyXss,
      ),
    ).toBeUndefined();

    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      const block = document.querySelector(
        '[data-testid="chat-bubble-agent"] [data-streamdown="code-block"]',
      );
      return {
        scrollWidth: root.scrollWidth,
        clientWidth: root.clientWidth,
        blockOverflowX: block ? getComputedStyle(block).overflowX : "",
      };
    });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    expect(["auto", "scroll"]).toContain(overflow.blockOverflowX);

    await shot(page, "mobile_markdown_chat.png", {
      fullPage: false,
      scale: "css",
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(bubble.locator("strong")).toContainText("bold");
    await shot(page, "mobile_markdown_chat_dark.png", {
      fullPage: false,
      scale: "css",
    });
  });

  test("renders user and agent bubbles like a messenger chat", async ({ page }) => {
    await page.goto("/");
    const hello = `hello bubbles ${Date.now()}`;
    const agentReply =
      "Hey, I'm here. Ask me anything, or send a goal and I'll turn it into work.";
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
    await expect(
      page.locator("article").filter({ has: agentBubble }).getByText("BusyBoy", { exact: true }),
    ).toHaveCount(0);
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
    expect(agentLeftGap).toBeLessThan(24);
    expect(agentBox!.width).toBeLessThanOrEqual(viewport!.width * 0.9);

    const colors = await page.evaluate(() => {
      const user = document.querySelector('[data-testid="chat-bubble-user"]');
      const agent = document.querySelector('[data-testid="chat-bubble-agent"]');
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--ui-muted)";
      probe.style.color = "var(--ui-primary)";
      document.body.appendChild(probe);
      const muted = getComputedStyle(probe).backgroundColor;
      const primary = getComputedStyle(probe).color;
      probe.style.color = "var(--ui-primary-foreground)";
      const primaryForeground = getComputedStyle(probe).color;
      probe.remove();
      const userStyle = user ? getComputedStyle(user) : null;
      const agentStyle = agent ? getComputedStyle(agent) : null;
      return {
        user: userStyle?.backgroundColor ?? "",
        agent: agentStyle?.backgroundColor ?? "",
        userColor: userStyle?.color ?? "",
        userBorder: userStyle?.borderTopWidth ?? "",
        agentBorderWidth: agentStyle?.borderTopWidth ?? "",
        userRadius: userStyle?.borderTopLeftRadius ?? "",
        userTail: userStyle?.borderBottomRightRadius ?? "",
        agentRadius: agentStyle?.borderTopLeftRadius ?? "",
        agentTail: agentStyle?.borderBottomLeftRadius ?? "",
        muted,
        primary,
        primaryForeground,
      };
    });
    expect(colors.user).toBe(colors.primary);
    expect(colors.agent).toBe(colors.muted);
    expect(colors.agent).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(colors.userBorder).toBe("0px");
    expect(colors.agentBorderWidth).toBe("0px");
    expect(colors.userRadius).not.toBe(colors.userTail);
    expect(colors.agentRadius).not.toBe(colors.agentTail);
    expect(colors.userColor).toBe(colors.primaryForeground);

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

  test("push navigation shows a 1-line task list and flat detail", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await expect(page.getByTestId("app-header-title")).toHaveText("BusyBoy");
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        if (!listed.ok()) return -1;
        const payload = (await listed.json()) as {
          tasks: Array<{ status: string }>;
        };
        return payload.tasks.filter(
          (task) => task.status === "needs_you" || task.status === "in_progress",
        ).length;
      })
      .toBe(0);
    await expect(page.getByTestId("app-tab-bar")).toHaveCount(0);
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    await expect(page.getByTestId("nav-chat")).toBeVisible();
    await expect(page.getByTestId("nav-tasks")).toBeVisible();
    await expect(page.getByTestId("settings-link")).toBeVisible();
    await expect(page.getByTestId("nav-tasks-needs-you")).toHaveCount(0);

    const stamp = Date.now();
    const parentGoal = `Draft a parent launch plan parent${stamp} __BUSYBOY_SLOW_TASK__`;
    const childGoal = `Write a child follow-up child${stamp} __BUSYBOY_SLOW_TASK__`;

    try {
      await page.getByLabel("Message").fill(parentGoal);
      await page.getByRole("button", { name: "Send" }).click();
      await beginTaskApproval(page, `parent${stamp}`);
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(`parent${stamp}`))?.status ?? "";
        }, { timeout: 45_000 })
        .toBe("in_progress");
      await openOverview(page);
      await expect(
        page.getByTestId("task-row").filter({ hasText: `parent${stamp}` }),
      ).toHaveAttribute("data-section", "in_progress");
      await page.goto("/");
      await holdTasksMatching(page, `parent${stamp}`);

      await page.getByLabel("Message").fill(childGoal);
      await page.getByRole("button", { name: "Send" }).click();
      await waitForTaskAndApprove(page, `child${stamp}`);
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.some((row) => row.intention.includes(`child${stamp}`));
        }, { timeout: 45_000 })
        .toBe(true);
      await holdTasksMatching(page, `child${stamp}`);

      const listed = await page.request.get("/api/tasks");
      expect(listed.ok()).toBe(true);
      const payload = (await listed.json()) as {
        tasks: Array<{ id: string; intention: string; refNumber: number }>;
      };
      const parent = payload.tasks.find((task) => task.intention.includes(`parent${stamp}`));
      const child = payload.tasks.find((task) => task.intention.includes(`child${stamp}`));
      expect(parent).toBeTruthy();
      expect(child).toBeTruthy();

      const linked = await page.request.patch(`/api/tasks/${child!.id}`, {
        data: { parentTaskId: parent!.id, status: "todo" },
      });
      expect(linked.ok()).toBe(true);

      await openOverview(page);
      await expect(page).toHaveURL(/\/tasks/);
      await expect(page.getByTestId("tasks-screen")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
      await expect(page.getByTestId("tasks-back")).toHaveCount(0);

      const parentRow = page.getByTestId("task-row").filter({ hasText: `parent${stamp}` });
      if ((await parentRow.count()) === 0) {
        await expect(parentRow).toBeVisible();
      }
      await expect(parentRow).toBeVisible();
      await expect(parentRow).toHaveAttribute(
        "data-section",
        /in_progress|needs_you|ready_for_review|todo|done|canceled/,
      );
      await expect(parentRow).not.toContainText("Urgent");
      await expect(parentRow).not.toContainText(`#${parent!.refNumber}`);
      await expect(page.getByTestId("tasks-list")).toBeVisible();
      await shot(page, "mobile_tasks_list.png", { fullPage: false, scale: "css" });

      await parentRow.click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${parent!.refNumber}$`));
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await expect(page.getByTestId("task-tasks-back")).toBeVisible();
      await page.getByTestId("task-more-toggle").click();
      await expect(page.getByTestId("task-ref")).toHaveText(`#${parent!.refNumber} Reference`);
      await expect(page.getByTestId("status-priority-line")).toBeVisible();
      await expect(page.getByRole("button", { name: "Done" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Continue chat" })).toHaveCount(0);
      await shot(page, "mobile_task_detail.png", { fullPage: false, scale: "css" });

      await page.getByTestId("priority-picker").click();
      await page.getByRole("option", { name: "Urgent" }).click();
      await expect(page.getByTestId("priority-picker")).toContainText("Urgent");
      await expect
        .poll(async () => {
          const persisted = await page.request.get(`/api/tasks/${parent!.id}`);
          if (!persisted.ok()) return "";
          return ((await persisted.json()) as { task: { priority: string } }).task.priority;
        })
        .toBe("urgent");

      await page.getByTestId("task-ref").click();
      await expect(page.getByLabel("Message")).toHaveValue(
        new RegExp(`#${parent!.refNumber}\\s*$`),
      );
      await expect(page.getByTestId("ref-copied")).toContainText(
        `#${parent!.refNumber} Referenced`,
      );

      await openOverview(page);
      if ((await parentRow.count()) === 0 || !(await parentRow.isVisible())) {
        await expandDoneGroups(page);
      }
      await parentRow.click();
      await page.getByTestId("task-more-toggle").click();
      await page.getByTestId("status-picker").click();
      await page.getByRole("option", { name: "Done" }).click();
      await expect(page.getByTestId("status-picker")).toContainText("Done");
      await expect(page.getByTestId("next-tasks")).toBeVisible();
      await expect
        .poll(async () => {
          const childListed = await page.request.get("/api/tasks");
          if (!childListed.ok()) return "";
          const childPayload = (await childListed.json()) as {
            tasks: Array<{ id: string; intention: string; status: string }>;
          };
          const childTask = childPayload.tasks.find((task) =>
            task.intention.includes(`child${stamp}`),
          );
          if (childTask?.status === "needs_you") {
            await page.request.post(`/api/tasks/${childTask.id}/confirm`, {
              data: { action: "approve" },
            });
            return "needs_you";
          }
          return childTask?.status ?? "";
        })
        .toMatch(/^(in_progress|done)$/);
      await holdTasksMatching(page, `child${stamp}`);
      await page.getByTestId("child-link").click();
      await expect(page.getByTestId("task-detail")).toContainText(`child${stamp}`, {
        timeout: 45_000,
      });
      await expect(page.getByTestId("parent-link")).toContainText(
        `#${parent!.refNumber}`,
        { timeout: 45_000 },
      );
      await page.getByTestId("parent-link").click();
      await expect(page.getByTestId("task-detail")).toHaveAttribute(
        "data-task-id",
        parent!.id,
      );

      await page.getByTestId("task-tasks-back").click();
      await expect(page.getByTestId("tasks-screen")).toBeVisible();
      const childRow = page.getByTestId("task-row").filter({ hasText: `child${stamp}` });
      if ((await childRow.count()) === 0 || !(await childRow.isVisible())) {
        await expandDoneGroups(page);
      }
      await expect(childRow).toBeVisible();
        if ((await page.getByTestId("task-row").filter({ hasText: `parent${stamp}` }).count()) === 0) {
        await expect(page.getByTestId("task-row").filter({ hasText: `parent${stamp}` })).toBeVisible();
      }
      await expect(page.getByTestId("task-row").filter({ hasText: `parent${stamp}` })).toBeVisible();
      await shot(page, "mobile_parent_fanout.png", { fullPage: false, scale: "css" });
    } finally {
      try {
        await holdTasksMatching(page, `parent${stamp}`);
        await holdTasksMatching(page, `child${stamp}`);
      } catch {
        // Keep the original assertion failure if cleanup races the test timeout.
      }
    }
  });

  test("records usage after a chat turn and shows task cost", async ({
    page,
    request,
    browser,
  }) => {
    const unauthenticated = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const unauthResponse = await unauthenticated.request.get("/api/usage");
    expect(unauthResponse.status()).toBe(401);
    await unauthenticated.close();

    await page.goto("/");
    const hello = `hello usage ${Date.now()}`;
    await page.getByLabel("Message").fill(hello);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("chat-bubble-agent").last()).toBeVisible();

    await expect
      .poll(async () => {
        const response = await page.request.get("/api/usage");
        if (!response.ok()) return 0;
        const body = (await response.json()) as {
          today: { calls: number; totalTokens: number; costUsd: number };
        };
        return body.today.calls;
      })
      .toBeGreaterThan(0);

    const usageResponse = await page.request.get("/api/usage");
    expect(usageResponse.status()).toBe(200);
    const usageBody = (await usageResponse.json()) as {
      today: { calls: number; totalTokens: number; costUsd: number };
      last7Days: { calls: number };
      last30Days: { calls: number };
      allTime: { calls: number; totalTokens: number };
      byModel: Array<{ model: string }>;
    };
    expect(usageBody.today.totalTokens).toBeGreaterThan(0);
    expect(usageBody.today.costUsd).toBeGreaterThan(0);
    expect(usageBody.last7Days.calls).toBeGreaterThan(0);
    expect(usageBody.last30Days.calls).toBeGreaterThan(0);
    expect(usageBody.allTime.calls).toBeGreaterThan(0);
    expect(usageBody.byModel.length).toBeGreaterThan(0);

    await openUsage(page);
    await expect(page).toHaveURL(/\/usage$/);
    await expect(page.getByTestId("usage-panel")).toBeVisible();
    await expect(page.getByTestId("usage-today")).toContainText("$");
    await expect(page.getByTestId("usage-by-model")).toContainText("mock/busyboy");
    await shot(page, "mobile_usage_panel.png", { fullPage: false, scale: "css" });
    await page.getByTestId("usage-back").click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByTestId("settings-back").click();
    await expect(page).toHaveURL(/\/$/);

    const goal = `Draft a usage packing list usage${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    await expect
      .poll(async () => {
        const listedTasks = await page.request.get("/api/tasks");
        if (!listedTasks.ok()) return "";
        const body = (await listedTasks.json()) as {
          tasks: Array<{
            intention: string;
            status: string;
            tokensUsed: number;
            costUsd: number;
          }>;
        };
        const task = body.tasks.find((row) => row.intention.includes(goal));
        if (!task || task.status !== "done") return task?.status ?? "";
        return task.tokensUsed > 0 && task.costUsd > 0 ? "done" : "missing-usage";
      })
      .toBe("done");

    await openOverview(page);
    await expect(page).toHaveURL(/\/tasks/);
    const listedUsage = await page.request.get("/api/tasks");
    expect(listedUsage.ok()).toBe(true);
    const usageTask = (
      (await listedUsage.json()) as {
        tasks: Array<{ intention: string; shortTitle?: string | null }>;
      }
    ).tasks.find((row) => row.intention.includes(goal));
    const usageRow = await expectTaskRow(
      page,
      usageTask?.shortTitle?.trim() || goal.split(" ").slice(0, 5).join(" "),
    );
    await usageRow.click();
    await expect(page).toHaveURL(/\/tasks\/\d+$/);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-usage")).toContainText("$");
    await expect(page.getByTestId("task-usage")).toContainText("tokens");
    await expect(page.getByTestId("task-usage")).not.toHaveText("$0.00");
    await shot(page, "mobile_task_usage.png", { fullPage: false, scale: "css" });

    const listed = await request.get("/api/tasks", {
      headers: { "Cache-Control": "no-cache" },
    });
    expect(listed.ok()).toBe(true);
    const payload = (await listed.json()) as {
      tasks: Array<{
        intention: string;
        refNumber: number;
        tokensUsed: number;
        costUsd: number;
      }>;
    };
    const opened = payload.tasks.find((row) =>
      page.url().endsWith(`/tasks/${row.refNumber}`),
    );
    expect(opened?.intention).toContain(goal);
    expect(opened?.tokensUsed ?? 0).toBeGreaterThan(0);
    expect(opened?.costUsd ?? 0).toBeGreaterThan(0);
  });

  test("dark mode task list is grouped, tappable, and greetings stay chat", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();

    const stamp = Date.now();
    const goal = `Draft a weekend packing list dark${stamp} __BUSYBOY_SLOW_TASK__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await beginTaskApproval(page, `dark${stamp}`);
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        return (
          payload.tasks.find((row) => row.intention.includes(`dark${stamp}`))?.status ?? ""
        );
      }, { timeout: 45_000 })
      .toBe("in_progress");
    const heldMessages = page.getByText("Held. The task will wait until you resume it.");
    const heldBefore = await heldMessages.count();
    await page.getByLabel("Message").fill(`hold the dark${stamp} packing`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(heldMessages).toHaveCount(heldBefore + 1);
    await expect
      .poll(async () => {
        const current = await listTasks(page);
        return (
          current.tasks.find((row) => row.intention.includes(`dark${stamp}`))?.status ?? ""
        );
      })
      .toBe("todo");

    const cardsBefore = await page.getByTestId("connector-confirmation-card").count();
    const tasksBefore = await page.request.get("/api/tasks");
    expect(tasksBefore.ok()).toBe(true);
    const beforePayload = (await tasksBefore.json()) as {
      tasks: Array<{ intention: string; status: string }>;
    };

    await page.getByLabel("Message").fill("안녕?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: "안녕?" }).last(),
    ).toBeVisible();
    await expect(page.getByTestId("chat-bubble-agent").last()).toContainText(/[가-힣]/);
    await expect(page.getByTestId("connector-confirmation-card")).toHaveCount(cardsBefore);

    const listed = await page.request.get("/api/tasks");
    expect(listed.ok()).toBe(true);
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; status: string }>;
    };
    expect(payload.tasks).toHaveLength(beforePayload.tasks.length);
    expect(payload.tasks.filter((task) => task.intention.includes("안녕"))).toHaveLength(0);
    expect(payload.tasks.some((task) => task.intention.includes(`dark${stamp}`))).toBe(true);

    await openOverview(page);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    const list = page.getByTestId("tasks-list");
    await expect(list).toBeVisible();

    const row = page.getByTestId("task-row").filter({ hasText: `dark${stamp}` });
    if ((await row.count()) === 0) {
      await expect(row).toBeVisible();
    }
    await expect(row).toBeVisible();
    await expect(row).toHaveJSProperty("tagName", "A");
    await expect(row).toHaveAttribute("data-section", "todo");
    await shot(page, "tasks_list_dark.png", { fullPage: false, scale: "css" });

    await row.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await page.getByTestId("task-more-toggle").click();
    await expect(page.getByTestId("status-picker")).toBeVisible();
    await expect(page.getByTestId("priority-picker")).toBeVisible();
    await expect(page.getByTestId("task-ref")).toHaveCount(1);
    await shot(page, "task_detail_dark.png", { fullPage: false, scale: "css" });
  });

  test("opens settings, saves a model, and keeps it after reload", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/, { timeout: 45_000 });
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-back")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByTestId("settings-memory-link")).toBeVisible();
    await expect(page.getByTestId("settings-usage-link")).toBeVisible();
    await openModelSettings(page);
    await expect(page.getByText("Main router model")).toBeVisible();
    await expect(page.getByText("Worker model")).toBeVisible();
    await expect(page.getByTestId("main-model-option")).toHaveCount(0);
    await page.getByTestId("main-model-toggle").click();

    const sonnet = page
      .getByTestId("main-model-option")
      .filter({ hasText: "anthropic/claude-sonnet-5.6" });
    await expect(sonnet).toBeVisible({ timeout: 45_000 });
    await shot(page, "mobile_settings.png", { fullPage: false, scale: "css" });
    await sonnet.click();
    await expect(page.getByTestId("settings-saved")).toHaveText("Saved");
    await expect(sonnet).toContainText("✓");

    await page.reload();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await openModelSettings(page);
    await page.getByTestId("main-model-toggle").click();
    await expect(
      page
        .getByTestId("main-model-option")
        .filter({ hasText: "anthropic/claude-sonnet-5.6" }),
    ).toContainText("✓");

    const persisted = await page.request.get("/api/settings");
    expect(persisted.ok()).toBe(true);
    expect(
      ((await persisted.json()) as { mainModel: string | null }).mainModel,
    ).toBe("anthropic/claude-sonnet-5.6");
    await shot(page, "mobile_settings_persisted.png", { fullPage: false, scale: "css" });
  });

  test("opens capabilities from settings and shows web_search and a connection status", async ({
    page,
  }) => {
    await page.goto("/");
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/, { timeout: 45_000 });
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await page.getByTestId("settings-capabilities-link").click();
    await expect(page).toHaveURL(/\/settings\/capabilities$/, { timeout: 45_000 });
    await expect(page.getByTestId("capabilities-screen")).toBeVisible();
    await expect(
      page.getByText("Everything the connected model can use. This list is read-only."),
    ).toBeVisible();
    await expect(page.getByTestId("capability-tool-web_search")).toBeVisible();
    await expect(page.getByTestId("capability-tool-web_search")).toContainText(
      "web_search",
    );
    await expect(
      page.getByTestId("capability-connection-github-status"),
    ).toBeVisible();
    await expect(
      page.getByTestId("capability-connection-notion-status"),
    ).toHaveText("Not connected");
    await expect(
      page.getByTestId("capability-tool-notion_search-unavailable"),
    ).toHaveText("Unavailable — not connected");
    await expect(
      page.getByTestId("capability-connection-slack-status"),
    ).toHaveText("Not configured");
    await expect(
      page.getByTestId("capability-tool-slack_send_message-unavailable"),
    ).toHaveText("Unavailable — not connected");
    await expect(
      page.getByTestId("capability-tool-merge_to_main-asks-first"),
    ).toHaveText("Asks you first");
    await expect(page.getByTestId("capabilities-main-model")).toBeVisible();
    await shot(page, "mobile_capabilities.png", { fullPage: false, scale: "css" });
  });

  test("settings shows Memory, Usage, and Capabilities links that open those pages", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-memory-link")).toBeVisible();
    await expect(page.getByTestId("settings-usage-link")).toBeVisible();
    await expect(page.getByTestId("settings-capabilities-link")).toBeVisible();

    await page.getByTestId("settings-memory-link").click();
    await expect(page).toHaveURL(/\/memory$/);
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await expect(page.getByTestId("memory-back")).toHaveText("Settings");
    await page.getByTestId("memory-back").click();
    await expect(page).toHaveURL(/\/settings$/);

    await page.getByTestId("settings-usage-link").click();
    await expect(page).toHaveURL(/\/usage$/);
    await expect(page.getByTestId("usage-panel")).toBeVisible();
    await expect(page.getByTestId("usage-back")).toHaveText("Settings");
    await page.getByTestId("usage-back").click();
    await expect(page).toHaveURL(/\/settings$/);

    await page.getByTestId("settings-capabilities-link").click();
    await expect(page).toHaveURL(/\/settings\/capabilities$/);
    await expect(page.getByTestId("capabilities-screen")).toBeVisible();
    await expect(page.getByTestId("capabilities-back")).toHaveText("Settings");
  });

  test("project and task pages show a Tasks back link", async ({ page }) => {
    await page.goto("/projects/demo");
    await expect(page.getByTestId("project-screen")).toBeVisible();
    const projectBack = page.getByTestId("project-tasks-back");
    await expect(projectBack).toHaveText("Tasks");
    await expect(projectBack).toHaveAttribute("href", "/tasks");

    await page.goto("/tasks/1");
    await expect(
      page.getByTestId("task-detail").or(page.getByTestId("task-missing")),
    ).toBeVisible();
    const taskBack = page.getByTestId("task-tasks-back");
    await expect(taskBack).toHaveText("Tasks");
    await expect(taskBack).toHaveAttribute("href", "/tasks");
  });

  test("direct /usage and /tasks routes render and survive refresh", async ({
    page,
  }) => {
    await page.goto("/usage");
    await expect(page).toHaveURL(/\/usage$/);
    await expect(page.getByTestId("usage-panel")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("usage-panel")).toBeVisible();

    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("nav-tasks")).toBeVisible();
    await expect(page.getByTestId("tasks-back")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
    await page.getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByLabel("Message")).toBeVisible();
  });

  test("confirmation card is actionable from the live path without reload", async ({
    page,
  }) => {
    const tasksLoaded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/tasks" &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await page.goto("/");
    await tasksLoaded;
    await expect(page.getByLabel("Message")).toBeVisible();
    const hangTasksList = (url: URL) => url.pathname === "/api/tasks";
    await page.route(hangTasksList, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await new Promise(() => undefined);
    });

    const goal = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main live ${Date.now()}`;
    try {
      await page.getByLabel("Message").fill(goal);
      await page.getByRole("button", { name: "Send" }).click();
      const card = page.getByTestId("connector-confirmation-card").last();
      await expect(card).toBeVisible({ timeout: 45_000 });
      await expect(card.getByTestId("connector-confirm-approve")).toBeVisible();
      await expect(card.getByTestId("connector-confirm-edit")).toBeVisible();
      await shot(page, "mobile_live_confirmation_actions.png", {
        fullPage: false,
        scale: "css",
      });
    } finally {
      await page.unroute(hangTasksList);
    }
  });

  test("header working count follows Needs You to In Progress to Done", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await openChat(page);
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        return payload.tasks.filter(
          (task) => task.status === "needs_you" || task.status === "in_progress",
        ).length;
      })
      .toBe(0);
    await expect(page.getByTestId("nav-tasks-needs-you")).toHaveCount(0);

    const stamp = Date.now();
    const goal = `Write a slow live counter ${stamp} __BUSYBOY_SLOW_TASK__`;
    try {
      const resultsBefore = await page.getByTestId("result-card").count();
      await page.getByLabel("Message").fill(goal);
      await page.getByRole("button", { name: "Send" }).click();
      await beginTaskApproval(page, goal);
      await expect(page.getByTestId("chat-bubble-user").filter({ hasText: goal })).toBeVisible();
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        }, { timeout: 20_000 })
        .toBe("in_progress");
      await openOverview(page);
      await expect(
        page.getByTestId("task-row").filter({ hasText: String(stamp) }),
      ).toHaveAttribute("data-section", "in_progress");
      await page.goto("/");
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return (
            payload.tasks.find((row) => row.intention.includes(goal))?.status ?? ""
          );
        })
        .toBe("done");
      await expect(page.getByTestId("result-card")).toHaveCount(resultsBefore + 1, {
        timeout: 45_000,
      });
      await expect(page.getByTestId("result-card").last()).toContainText(
        "The requested work is finished.",
      );
      await expect(page.getByTestId("nav-tasks-needs-you")).toHaveCount(0);
      await shot(page, "mobile_live_working_count.png", {
        fullPage: false,
        scale: "css",
      });
    } finally {
      await holdTasksMatching(page, goal);
    }
  });

  test("holding an in-progress task keeps it held and clears the working count", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    const goal = `Write a slow stop-race checklist ${Date.now()} __BUSYBOY_SLOW_TASK__`;
    try {
      await page.getByLabel("Message").fill(goal);
      await page.getByRole("button", { name: "Send" }).click();
      await beginTaskApproval(page, goal);
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.intention.includes(goal))?.status ?? "";
        }, { timeout: 20_000 })
        .toBe("in_progress");

      let taskId = "";
      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          const task = payload.tasks.find((row) => row.intention.includes(goal));
          taskId = task?.id ?? "";
          return task?.status ?? "";
        })
        .toBe("in_progress");
      const held = await page.request.post(`/api/tasks/${taskId}/confirm`, {
        headers: testApiHeaders,
        data: { action: "hold" },
      });
      expect(held.ok()).toBe(true);

      await expect
        .poll(async () => {
          const payload = await listTasks(page);
          return payload.tasks.find((row) => row.id === taskId)?.status ?? "";
        })
        .toBe("todo");
      await openOverview(page);
      await expect(
        page.getByTestId("task-row").filter({ hasText: goal.split(" ").slice(-2)[0] ?? goal }),
      ).toHaveAttribute("data-section", "todo");
      await page.goto("/");

      await page.waitForTimeout(9_000);
      const afterSlowStep = await listTasks(page);
      expect(afterSlowStep.tasks.find((row) => row.id === taskId)?.status).toBe(
        "todo",
      );
      await expect(page.getByTestId("nav-tasks-needs-you")).toHaveCount(0);
    } finally {
      await holdTasksMatching(page, goal);
    }
  });

  test("tasks list shows loading instead of the empty state on reload", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Draft a loading list checklist ${Date.now()} __BUSYBOY_SLOW_TASK__`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        return payload.tasks.some((row) => row.intention.includes(goal));
      }, { timeout: 45_000 })
      .toBe(true);

    const delayTasksList = (url: URL) => url.pathname === "/api/tasks";
    await page.route(delayTasksList, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fallback();
    });

    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-loading")).toBeVisible();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("needs-you-clear")).toHaveCount(0);
    await expect(
      page.getByTestId("task-row").filter({ hasText: goal.split(" ").slice(0, 5).join(" ") }),
    ).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    await shot(page, "mobile_tasks_loading_not_empty.png", {
      fullPage: false,
      scale: "css",
    });
    await page.unroute(delayTasksList);
    await holdTasksMatching(page, goal);
  });

  test("task detail load failure shows a retryable error instead of hanging", async ({
    page,
  }) => {
    await page.goto("/");
    const goal = `Draft a detail load checklist ${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => {
        const payload = await listTasks(page);
        return payload.tasks.some((row) => row.intention.includes(goal));
      }, { timeout: 45_000 })
      .toBe(true);
    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ intention: string; refNumber: number }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task).toBeTruthy();

    let failDetail = true;
    const detailPath = `/api/tasks/${task!.refNumber}`;
    const matchDetail = (url: URL) => url.pathname === detailPath;
    const hangTasksList = (url: URL) => url.pathname === "/api/tasks";
    const blockEvents = (url: URL) => url.pathname === "/api/events";
    await page.route(matchDetail, async (route) => {
      if (failDetail) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "forced detail failure" }),
        });
        return;
      }
      await route.fallback();
    });
    await page.route(hangTasksList, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await new Promise(() => undefined);
    });
    await page.route(blockEvents, async (route) => {
      await route.abort();
    });

    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-load-error")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("task-load-error")).toHaveText(
      "Could not load task.",
    );
    await expect(page.getByTestId("task-load-retry")).toBeVisible();
    await expect(page.getByText("Loading task…")).toHaveCount(0);
    await shot(page, "mobile_task_detail_load_error.png", {
      fullPage: false,
      scale: "css",
    });

    failDetail = false;
    await page.getByTestId("task-load-retry").click();
    await expect(page.getByTestId("task-detail")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("task-detail")).toContainText(goal);
    await page.unroute(hangTasksList);
    await page.unroute(blockEvents);
    await holdTasksMatching(page, goal);
  });

  test("shows a live reply status row and keeps the composer usable", async ({
    page,
  }) => {
    await openChat(page);
    const first = `Write a slow plan checklist ${Date.now()} __BUSYBOY_SLOW_PLAN__`;
    const input = page.getByLabel("Message");
    await input.fill(first);
    await page.getByRole("button", { name: "Send" }).click();

    const status = page.locator(
      '[data-testid="reply-status-row"][data-reply-state="working"]',
    );
    await expect(status.first()).toBeVisible();
    await expect(status.first().getByTestId("reply-status-avatar")).toBeVisible();
    await expect(status.first().getByTestId("reply-status-text")).toContainText(
      /Working on it|Thinking|Planning|Searching the web/,
    );
    await expect(input).toBeEnabled();
    await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
    await shot(page, "mobile_reply_status_inflight.png", {
      fullPage: false,
      scale: "css",
    });

    const second = `hello while planning ${Date.now()}`;
    await input.fill(second);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: second }),
    ).toBeVisible();
    await expect(input).toBeEnabled();

    await waitForTaskAndApprove(page, first);
    await expect(page.getByTestId("result-card").last()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("chat-bubble-agent").last()).toBeVisible();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: first }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="reply-status-row"][data-reply-state="working"]'),
    ).toHaveCount(0);
    await holdTasksMatching(page, "slow plan checklist");
  });

  test("bottom nav opens Tasks, project, decision banner, and keeps the composer usable", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await openChat(page);
    await expect(page.getByTestId("app-tab-bar")).toHaveCount(0);
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    await expect(page.getByTestId("app-header-title")).toHaveText("BusyBoy");
    await expect(page.getByLabel("Message")).toBeEnabled();

    const stamp = Date.now();
    const project = `Nav${stamp}`;
    await page.getByLabel("Message").fill(`Start a project: ${project}`);
    await page.getByRole("button", { name: "Send" }).click();
    const plan = page.getByTestId("project-plan-card").filter({ hasText: project });
    await expect(plan).toBeVisible({ timeout: 45_000 });
    await plan.scrollIntoViewIfNeeded();
    await shot(page, "after-01-chat-home.png", { fullPage: false, scale: "css" });
    const approvePlan = plan.getByTestId("project-plan-approve");
    if (await approvePlan.isVisible()) {
      await approvePlan.click();
    }

    await openOverview(page);
    await expect
      .poll(async () => {
        if ((await page.getByTestId("project-heading").filter({ hasText: project }).count()) > 0) {
          return true;
        }
        await expandDoneGroups(page);
        return (await page.getByTestId("project-heading").filter({ hasText: project }).count()) > 0;
      }, { timeout: 45_000 })
      .toBe(true);
    const listedProjects = await page.request.get(`/api/projects?ts=${Date.now()}`);
    expect(listedProjects.ok()).toBe(true);
    const projectPayload = (await listedProjects.json()) as {
      projects: Array<{ id: string; name: string }>;
    };
    const projectId = projectPayload.projects.find((row) => row.name === project)?.id;
    expect(projectId).toBeTruthy();
    await page.goto(`/projects/${projectId}`);
    await expect(page).toHaveURL(/\/projects\//);
    await expect(page.getByTestId("project-screen")).toBeVisible();
    await expect(page.getByRole("heading", { name: project })).toBeVisible();
    await expect(page.getByTestId("project-tasks-back")).toBeVisible();
    await expect(page.getByTestId("project-goal")).toBeVisible({ timeout: 45_000 });
    await shot(page, "after-03-project-detail.png", { fullPage: false, scale: "css" });
    await page.getByTestId("project-task-row").first().click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-tasks-back")).toBeVisible();
    await expect(page.getByTestId("task-loop-stepper").locator("li")).toHaveCount(5);
    await expect(page.getByTestId("task-loop-stepper").locator("li")).toHaveText([
      "Align",
      "Execute",
      "Review",
      "Ship",
      "Retro",
    ]);
    await expect(page.getByTestId("task-loop-phase")).toHaveCount(0);
    await shot(page, "after-04-task-detail.png", { fullPage: false, scale: "css" });
    await page.getByTestId("task-tasks-back").click();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await page.getByTestId("nav-chat").click();
    await expect(page.getByLabel("Message")).toBeVisible();

    const decision = `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main nav${stamp}`;
    await page.getByLabel("Message").fill(decision);
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
    const decisionReply = page.getByTestId("chat-bubble-agent").last();
    await expect(decisionReply).toContainText("Approve the merge card to continue.");
    await expect(decisionReply.getByTestId("web-search-sources")).toHaveCount(0);
    await expect(
      page.getByTestId("chat-bubble-agent").filter({ hasText: /^Needs You:/ }),
    ).toHaveCount(0);
    await shot(page, "after-05-decision-in-chat.png", { fullPage: false, scale: "css" });

    await page.getByTestId("nav-tasks").click();
    await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
    await shot(page, "after-02-tasks-nav.png", { fullPage: false });
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await page.goto(`/projects/${projectId}`);
    await expect(page).toHaveURL(/\/projects\//);
    await expect(page.getByTestId("project-screen")).toBeVisible();
    await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
    await shot(page, "after-03-project-detail.png", { fullPage: false, scale: "css" });
    await page.getByTestId("project-task-row").first().click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
    await shot(page, "after-04-task-detail.png", { fullPage: false, scale: "css" });
    await page.getByTestId("task-tasks-back").click();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await page.getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByLabel("Message")).toBeVisible();
    await openMemory(page);
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
    await shot(page, "after-06-memory.png", { fullPage: false, scale: "css" });
    await page.getByTestId("nav-chat").click();
    await expect(page.getByTestId("chat-stream")).toBeVisible();
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible();
    await card.getByTestId("connector-confirm-approve").click();
    await expect(page.getByText("Merged the pull request into main.").last()).toBeVisible({
      timeout: 45_000,
    });

    const slow = `Write a slow plan checklist nav${stamp} __BUSYBOY_SLOW_PLAN__`;
    await page.getByLabel("Message").fill(slow);
    await page.getByRole("button", { name: "Send" }).click();
    const status = page.locator(
      '[data-testid="reply-status-row"][data-reply-state="working"]',
    );
    await expect(status.first()).toBeVisible();
    await expect(page.getByLabel("Message")).toBeEnabled();
    await page.getByLabel("Message").fill(`hello while working ${stamp}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: `hello while working ${stamp}` }),
    ).toBeVisible();
    await waitForTaskAndApprove(page, slow);
    await holdTasksMatching(page, slow);

    const prGoal = `Write a PR note nav${stamp} __BUSYBOY_PR_RESULT__`;
    await page.getByLabel("Message").fill(prGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, prGoal);
    const prResult = page.getByTestId("result-card").filter({ hasText: "pull request" }).last();
    await expect(prResult.getByTestId("pr-link")).toBeVisible({ timeout: 45_000 });
    await prResult.scrollIntoViewIfNeeded();
    await shot(page, "after-01-chat-home.png", { fullPage: false, scale: "css" });
    await holdTasksMatching(page, prGoal);

    await expect(page.getByTestId("bottom-nav")).toBeVisible();
  });

  test("desktop layout keeps bottom nav and settings gear without a sidebar", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openChat(page);
    await expect(page.getByTestId("app-drawer")).toHaveCount(0);
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    const nav = await page.getByTestId("bottom-nav").boundingBox();
    expect(nav).toBeTruthy();
    expect(nav!.width).toBeGreaterThan(nav!.height);
    expect(nav!.y + nav!.height).toBeGreaterThan(796);
    expect(nav!.x).toBeLessThan(8);
    await expect(page.getByTestId("settings-link")).toBeVisible();
    await page.getByTestId("nav-tasks").click();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("tasks-back")).toHaveCount(0);
    await page.getByTestId("settings-link").click();
    await page.getByTestId("settings-memory-link").click();
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await expect(page.getByTestId("memory-back")).toBeVisible();
    await page.getByTestId("memory-back").click();
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-back")).toBeVisible();
  });
});
