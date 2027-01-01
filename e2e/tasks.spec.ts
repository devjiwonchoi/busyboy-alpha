import { expect, test, type Page } from "./fixtures";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const headers = { "Cache-Control": "no-cache" };
const artifacts = "/opt/cursor/artifacts";

type ListedTask = {
  id: string;
  intention: string;
  shortTitle?: string | null;
  status: string;
  refNumber: number;
  prUrl?: string | null;
  listSection?: string;
  needsYouKind?: string | null;
  actionHref?: string;
};

type NeedsYouRow = {
  id: string;
  taskId: string | null;
  shortTitle: string;
  needsYouKind: string;
  actionHref: string;
};

async function listPayload(page: Page) {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
  expect(listed.ok()).toBe(true);
  return (await listed.json()) as { tasks: ListedTask[]; needsYou?: NeedsYouRow[] };
}

async function taskByIntention(page: Page, needle: string) {
  return (await listPayload(page)).tasks.find((task) => task.intention.includes(needle)) ?? null;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({
    path: path.join(artifacts, name),
    fullPage: false,
  });
}

test.describe("Tasks list v8", () => {
  test("All clear when nothing needs the user", async ({ page }) => {
    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
    await expect(page.getByTestId("needs-you-section")).toBeVisible();
    await expect(page.getByTestId("needs-you-clear")).toHaveText("All clear");
    await expect(page.getByRole("button", { name: /Review|Approve|Answer|Retry/ })).toHaveCount(0);
  });

  test("Needs you rows deep-link by derived kind and stay ordered", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const stamp = Date.now();
    const project = `Plan${stamp}`;
    const reviewGoal = `Write a PR that documents review ${stamp}`;

    await page.goto("/");
    await page.getByLabel("Message").fill(`Start a project: ${project}`);
    await page.getByRole("button", { name: "Send" }).click();
    const plan = page.getByTestId("project-plan-card").filter({ hasText: project });
    await expect(plan).toBeVisible({ timeout: 45_000 });

    await page.goto("/tasks");
    const approveRow = page
      .getByTestId("needs-you-section")
      .getByTestId("task-row")
      .filter({ hasText: project });
    await expect(approveRow).toBeVisible({ timeout: 20_000 });
    await expect(approveRow).toHaveAttribute("data-needs-you-kind", "approve");
    await expect(approveRow).toHaveAttribute("href", /\/\?card=/);
    await approveRow.click();
    await expect(page).toHaveURL(/\/\?card=/);
    await expect(page.getByTestId("project-plan-card").filter({ hasText: project })).toBeVisible();

    await page.getByTestId("project-plan-edit").click();
    await expect(page.getByText(`Send the change you want for ${project}`)).toBeVisible({
      timeout: 20_000,
    });
    await page.goto("/tasks");
    const answerRow = page
      .getByTestId("needs-you-section")
      .getByTestId("task-row")
      .filter({ hasText: project });
    await expect(answerRow).toBeVisible({ timeout: 20_000 });
    await expect(answerRow).toHaveAttribute("data-needs-you-kind", "answer");
    await expect(answerRow).toHaveAttribute("href", /reply=1/);
    await answerRow.click();
    await expect(page).toHaveURL(/reply=1/);
    await expect(page.getByLabel("Message")).toBeFocused();

    await page.goto("/");
    await page.getByLabel("Message").fill(reviewGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `review ${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("ready_for_review");

    await page.goto("/tasks?view=all");
    const rows = page.getByTestId("needs-you-section").getByTestId("task-row");
    await expect(rows.first()).toHaveAttribute("data-needs-you-kind", "review");
    const kinds = await rows.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-needs-you-kind") ?? ""),
    );
    const rank = (kind: string) =>
      kind === "review" ? 0 : kind === "approve" ? 1 : kind === "answer" ? 2 : 3;
    for (let index = 1; index < kinds.length; index += 1) {
      expect(rank(kinds[index]!)).toBeGreaterThanOrEqual(rank(kinds[index - 1]!));
    }
    const reviewRow = rows.filter({ hasText: /Write a PR that/ });
    await expect(reviewRow).toHaveAttribute("href", /\/tasks\//);
    await reviewRow.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-loop-pr")).toBeVisible();
  });

  test("failed tasks show a red row that opens Retry on detail", async ({ page }) => {
    test.setTimeout(120_000);
    const goal = `Draft a checklist fail ${Date.now()} __BUSYBOY_FORCE_WORKER_ERROR__`;
    await page.goto("/");
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, "checklist fail"))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("needs_you");
    const task = await taskByIntention(page, "checklist fail");
    expect(task?.listSection).toBe("stalled");

    await page.goto("/tasks?view=all");
    const row = page.getByTestId("task-row").filter({ hasText: task!.shortTitle ?? "Draft a checklist" });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-section", "stalled");
    await expect(row.getByTestId("task-dot-stalled")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await row.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-retry")).toBeVisible();
  });

  test("closed PR task is not in Needs you", async ({ page }) => {
    test.setTimeout(120_000);
    const goal = `Write a PR that covers closed list ${Date.now()}`;
    await page.goto("/");
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => {
        const current = await taskByIntention(page, "closed list");
        return current?.status === "ready_for_review" && Boolean(current.prUrl);
      }, { timeout: 45_000 })
      .toBe(true);
    const task = await taskByIntention(page, "closed list");
    await page.goto("/tasks");
    await expect(
      page.getByTestId("needs-you-section").getByTestId("task-row").filter({
        hasText: task!.shortTitle ?? "Write a PR",
      }),
    ).toBeVisible();

    const body = JSON.stringify({
      action: "closed",
      repository: { full_name: "devjiwonchoi/busyboy-alpha" },
      pull_request: {
        html_url: task!.prUrl,
        number: Number(task!.prUrl!.split("/").pop()),
        merged: false,
        state: "closed",
      },
    });
    const signature = `sha256=${createHmac("sha256", "test-github-webhook-secret")
      .update(body)
      .digest("hex")}`;
    const webhook = await page.request.post("/api/github/webhook", {
      headers: {
        "content-type": "application/json",
        "x-github-event": "pull_request",
        "x-hub-signature-256": signature,
      },
      data: body,
    });
    expect(webhook.ok()).toBe(true);

    await expect
      .poll(async () => (await taskByIntention(page, "closed list"))?.status ?? "", {
        timeout: 20_000,
      })
      .toBe("canceled");
    await page.goto("/tasks");
    await expect(
      page.getByTestId("needs-you-section").getByTestId("task-row").filter({
        hasText: task!.shortTitle ?? "Write a PR",
      }),
    ).toHaveCount(0);
    await expect(page.getByTestId("needs-you-clear")).toHaveText("All clear");
  });

  test("Queued and Done expand inline and short titles render", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    const queuedGoal = `Draft a queued checklist ${stamp} __BUSYBOY_SLOW_TASK__`;
    const doneGoal = `Draft a finished checklist ${stamp}`;

    await page.goto("/");
    await page.getByLabel("Message").fill(queuedGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `queued checklist ${stamp}`))?.id ?? "", {
        timeout: 45_000,
      })
      .not.toBe("");
    const queued = await taskByIntention(page, `queued checklist ${stamp}`);
    await page.getByLabel("Message").fill(`hold the queued checklist ${stamp}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `queued checklist ${stamp}`))?.status ?? "", {
        timeout: 20_000,
      })
      .toBe("todo");
    expect(queued?.id).toBeTruthy();

    await page.getByLabel("Message").fill(doneGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `finished checklist ${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("done");

    const queuedTask = await taskByIntention(page, `queued checklist ${stamp}`);
    const doneTask = await taskByIntention(page, `finished checklist ${stamp}`);
    expect(queuedTask?.shortTitle).toBeTruthy();
    expect(doneTask?.shortTitle).toBeTruthy();
    expect((queuedTask?.shortTitle ?? "").split(" ").length).toBeLessThanOrEqual(6);

    await page.goto("/tasks?view=all");
    await expect(page.getByTestId("queued-toggle")).toHaveText(/Queued \d+ ›/);
    await expect(page.getByTestId("closed-toggle")).toHaveText(/Done \d+ ›/);
    await expect(
      page.getByTestId("task-row").filter({ hasText: queuedTask!.shortTitle! }),
    ).toHaveCount(0);
    await page.getByTestId("queued-toggle").click();
    const queuedRow = page
      .getByTestId("queued-tasks-list")
      .getByTestId("task-row")
      .filter({ hasText: queuedTask!.shortTitle! });
    await expect(queuedRow).toBeVisible();
    await expect(queuedRow).toHaveAttribute("href", `/tasks/${queuedTask!.refNumber}`);
    await page.getByTestId("closed-toggle").click();
    await expect(
      page
        .getByTestId("done-tasks-list")
        .getByTestId("task-row")
        .filter({ hasText: doneTask!.shortTitle! }),
    ).toBeVisible();
  });

  test("Projects tab groups remaining work under muted project names", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const name = `Group${Date.now()}`;
    await page.goto("/");
    await page.getByLabel("Message").fill(`Start a project: ${name}`);
    await page.getByRole("button", { name: "Send" }).click();
    const plan = page.getByTestId("project-plan-card").filter({ hasText: name });
    await expect(plan).toBeVisible({ timeout: 45_000 });
    await plan.getByTestId("project-plan-approve").click();
    await expect(plan.getByTestId("project-plan-decided")).toContainText("Approved", {
      timeout: 45_000,
    });

    await page.goto("/tasks");
    const group = page.getByTestId("project-group").filter({ hasText: name });
    await expect(group).toBeVisible({ timeout: 45_000 });
    await expect(group.getByTestId("project-progress")).toBeVisible();
    await expect(group.getByTestId("project-row")).toHaveAttribute("href", /\/projects\//);
    const row = group.getByTestId("task-row").first();
    if ((await row.count()) === 0) {
      await page.getByTestId("closed-toggle").click();
    }
    await expect(group.getByTestId("task-row").first()).toBeVisible();
    const title = await group.getByTestId("task-row").first().locator("span").last().textContent();
    expect((title ?? "").split(" ").filter(Boolean).length).toBeLessThanOrEqual(6);
  });
});

test.describe("Tasks list screenshots", () => {
  test("captures light and dark mobile and desktop", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    await page.goto("/");
    await page.getByLabel("Message").fill(`Draft a checklist shot${stamp}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `shot${stamp}`))?.id ?? "", {
        timeout: 45_000,
      })
      .not.toBe("");

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/tasks");
      await expect(page.getByTestId("tasks-screen")).toBeVisible();
      await shot(page, `tasks-v8-mobile-${scheme}.png`);
      await page.goto("/tasks?view=all");
      await shot(page, `tasks-v8-mobile-all-${scheme}.png`);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/tasks");
      await shot(page, `tasks-v8-desktop-${scheme}.png`);
      await page.goto("/tasks?view=all");
      await shot(page, `tasks-v8-desktop-all-${scheme}.png`);
    }
  });
});
