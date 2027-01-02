import { expect, test, type Page } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";
import { expandDoneGroups } from "./tasks-list";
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
  test("empty list keeps the Tasks chrome and filter", async ({ page }) => {
    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
    await expect(page.getByTestId("tasks-view-projects")).toHaveCount(0);
    await expect(page.getByTestId("tasks-view-all")).toHaveCount(0);
    await expect(page.getByTestId("tasks-filter")).toHaveAccessibleName("Filter tasks");
    await expect(page.getByTestId("tasks-filter")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("tasks-empty")).toHaveText("No tasks yet.");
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
    const approve = plan.getByTestId("project-plan-approve");
    if (await approve.isVisible()) {
      await approve.click();
    }

    const approveGoal = `Draft a gated checklist approve${stamp} __BUSYBOY_SLOW_TASK__`;
    await page.goto("/");
    await page.getByLabel("Message").fill(approveGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `approve${stamp}`))?.id ?? "", {
        timeout: 45_000,
      })
      .not.toBe("");
    const gated = await taskByIntention(page, `approve${stamp}`);
    await page.request.post(`/api/tasks/${gated!.id}/confirm`, {
      data: { action: "hold" },
    });
    await page.request.patch(`/api/tasks/${gated!.id}`, {
      data: { status: "needs_you" },
    });

    await page.goto("/tasks");
    const approveRow = page
      .getByTestId("task-row")
      .filter({ hasText: `approve${stamp}` });
    await expect(approveRow).toBeVisible({ timeout: 20_000 });
    await expect(approveRow).toHaveAttribute("data-needs-you-kind", "approve");
    await expect(approveRow).toHaveAttribute("href", /\/tasks\//);
    await approveRow.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-approve")).toBeVisible();

    await page.request.patch(`/api/tasks/${gated!.id}`, {
      data: { status: "needs_you" },
    });
    await page.request.post(`/api/tasks/${gated!.id}/confirm`, {
      data: { action: "edit" },
    });
    await page.goto("/tasks");
    const answerRow = page
      .getByTestId("task-row")
      .filter({ hasText: `approve${stamp}` });
    await expect(answerRow).toBeVisible({ timeout: 20_000 });
    await expect(answerRow).toHaveAttribute("data-needs-you-kind", "answer");
    await expect(answerRow).toHaveAttribute("href", /\/tasks\//);
    await answerRow.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();

    await page.goto("/");
    await page.getByLabel("Message").fill(reviewGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `review ${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("ready_for_review");

    await page.goto("/tasks?view=all");
    const reviewRow = page
      .locator('[data-testid="task-row"][data-section="ready_for_review"]')
      .filter({ hasText: /Write a PR that/ });
    await expect(reviewRow).toBeVisible();
    await expect(reviewRow.getByTestId("task-status-ready_for_review")).toBeVisible();
    await expect(reviewRow).toHaveAttribute("href", /\/tasks\//);
    await reviewRow.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-loop-pr")).toBeVisible();
  });

  test("failed tasks show a red row that opens the needs-you action on detail", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const goal = `Draft a checklist fail ${Date.now()} __BUSYBOY_FORCE_WORKER_ERROR__`;
    await page.goto("/");
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "checklist fail");
    await expect
      .poll(async () => (await taskByIntention(page, "checklist fail"))?.status ?? "", {
        timeout: 60_000,
      })
      .toBe("needs_you");
    const task = await taskByIntention(page, "checklist fail");
    expect(task?.listSection).toBe("needs_you");

    await page.goto("/tasks?view=all");
    const row = page.getByTestId("task-row").filter({ hasText: task!.shortTitle ?? "Draft a checklist" });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-section", "needs_you");
    await expect(row.getByTestId("task-status-needs_you")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await row.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-retry")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(page.getByTestId("task-primary-action")).toBeVisible();
  });

  test("detail renders persisted steps and check links", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    await page.goto("/");
    await page.getByLabel("Message").fill(`Draft a checklist detail${stamp} __BUSYBOY_SLOW_TASK__`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `detail${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("in_progress");
    const task = await taskByIntention(page, `detail${stamp}`);
    const detail = await page.request.get(`/api/tasks/${task!.id}`);
    expect(detail.ok()).toBe(true);
    const payload = (await detail.json()) as {
      task: {
        stepProgress?: Array<{ id: string; title: string }>;
        checks?: Array<{ id: string; criterion: string; checker: string; status: string }>;
      };
    };
    expect(payload.task.stepProgress?.length ?? 0).toBeGreaterThan(0);
    expect(payload.task.checks?.length ?? 0).toBeGreaterThan(0);
    expect(payload.task.checks?.[0]?.checker).toMatch(/auto|human/);

    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-loop-stepper").locator("li")).toHaveCount(5);
    await expect(page.getByTestId("task-loop-stepper").locator("li")).toHaveText([
      "Align",
      "Execute",
      "Review",
      "Ship",
      "Retro",
    ]);
    await expect(page.getByTestId("task-loop-phase")).toHaveCount(0);
    await expect(page.getByTestId("task-loop-stepper")).not.toContainText("Iterate");
    await expect(page.getByTestId("task-loop-stepper")).not.toContainText("Moniterate");
    await expect(page.getByRole("heading", { name: "Intention" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "End state" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Subtasks" })).toBeVisible();
    const stepLink = page.getByTestId("task-step-row").first();
    if ((await stepLink.count()) > 0) {
      await expect(stepLink).toHaveAttribute(
        "href",
        new RegExp(`/tasks/${task!.refNumber}/steps/`),
      );
    }
    const checkLink = page.getByTestId("task-check-row").first();
    if ((await checkLink.count()) > 0) {
      await expect(checkLink).toHaveAttribute(
        "href",
        new RegExp(`/tasks/${task!.refNumber}/checks/`),
      );
    }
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
      page.getByTestId("task-row").filter({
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
      page.locator('[data-testid="task-row"][data-section="needs_you"]').filter({
        hasText: task!.shortTitle ?? "Write a PR",
      }),
    ).toHaveCount(0);
    await expandDoneGroups(page);
    const closedRow = page.getByTestId("task-row").filter({
      hasText: task!.shortTitle ?? "Write a PR",
    });
    await expect(closedRow).toBeVisible();
    await expect(closedRow).toHaveAttribute("data-section", "canceled");
    await expect(closedRow.getByTestId("task-status-canceled")).toBeVisible();
    await expect(closedRow.locator(".t-body")).toHaveCSS("text-decoration-line", "line-through");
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
    const queuedRow = page.getByTestId("task-row").filter({ hasText: queuedTask!.shortTitle! });
    await expect(queuedRow).toBeVisible();
    await expect(queuedRow).toHaveAttribute("data-section", "todo");
    await expect(queuedRow.getByTestId("task-status-todo")).toBeVisible();
    await expect(queuedRow).toHaveAttribute("href", `/tasks/${queuedTask!.refNumber}`);
    await expect(page.getByTestId("done-toggle").first()).toHaveAttribute("aria-expanded", "false");
    await expect(
      page.getByTestId("task-row").filter({ hasText: doneTask!.shortTitle! }),
    ).toBeHidden();
    await expandDoneGroups(page);
    const doneRow = page.getByTestId("task-row").filter({ hasText: doneTask!.shortTitle! });
    await expect(doneRow).toBeVisible();
    await expect(doneRow.getByTestId("task-status-done")).toBeVisible();
  });

  test("project sections collapse, remember state, and show status icons", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    await page.goto("/");
    await page.getByLabel("Message").fill(`Draft a checklist collapse${stamp} __BUSYBOY_SLOW_TASK__`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `collapse${stamp}`))?.id ?? "", {
        timeout: 45_000,
      })
      .not.toBe("");
    const task = await taskByIntention(page, `collapse${stamp}`);

    await page.goto("/tasks");
    const section = page.getByTestId("project-section").first();
    await expect(section).toBeVisible();
    const toggle = section.getByTestId("project-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const row = page.getByTestId("task-row").filter({ hasText: task!.shortTitle ?? `collapse${stamp}` });
    await expect(row).toBeVisible();
    await expect(row.locator("[data-list-state]")).toBeVisible();
    await expect(page.getByTestId("task-status-merged")).toHaveCount(0);
    await expect(page.getByTestId("task-status-closed")).toHaveCount(0);
    await expect(page.getByTestId("task-status-complete")).toHaveCount(0);
    await expect(page.getByTestId("project-heading").last()).toHaveText("One-off tasks");
    await expect(page.getByText("No project")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(row).toBeHidden();

    await page.reload();
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("project-toggle").first()).toHaveAttribute("aria-expanded", "false");
    await page.getByTestId("project-toggle").first().click();
    await expect(page.getByTestId("task-row").filter({ hasText: task!.shortTitle ?? `collapse${stamp}` })).toBeVisible();

    await row.click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
  });

  test("project tasks show the project name and the list filters by project and status", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const name = `Group${Date.now()}`;
    await page.goto("/");
    await page.getByLabel("Message").fill(`Start a project: ${name}`);
    await page.getByRole("button", { name: "Send" }).click();
    const plan = page.getByTestId("project-plan-card").filter({ hasText: name });
    await expect(plan).toBeVisible({ timeout: 45_000 });
    const approve = plan.getByTestId("project-plan-approve");
    if (await approve.isVisible()) {
      await approve.click();
    }
    await expect(plan.getByTestId("project-plan-decided")).toContainText("Approved", {
      timeout: 45_000,
    });

    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-filter")).toBeVisible();
    const projectLabel = page.getByTestId("project-heading").filter({ hasText: name }).first();
    await expect(projectLabel).toBeVisible({ timeout: 45_000 });
    await expandDoneGroups(page);
    const row = page
      .getByTestId("project-section")
      .filter({ has: page.getByTestId("project-heading").filter({ hasText: name }) })
      .getByTestId("task-row")
      .first();
    await expect(row).toBeVisible();
    const title = await row.locator(".t-body").first().textContent();
    expect((title ?? "").split(" ").filter(Boolean).length).toBeLessThanOrEqual(6);

    await page.getByTestId("tasks-filter").click();
    await expect(page.getByTestId("tasks-filter-dialog")).toBeVisible();
    await page.getByTestId("tasks-filter-project").filter({ hasText: name }).click();
    await page.getByTestId("tasks-filter-status-in_progress").click();
    await page.getByTestId("tasks-filter-done").click();
    await expect(page.getByTestId("tasks-filter")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("tasks-filter")).toHaveAccessibleName(`Filter tasks · In progress · ${name}`);
    await page.getByTestId("tasks-filter").click();
    await page.getByTestId("tasks-filter-clear").click();
    await page.getByTestId("tasks-filter-done").click();
    await expect(page.getByTestId("tasks-filter")).toHaveAccessibleName("Filter tasks");
    await expect(page.getByTestId("tasks-filter")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("project-heading").filter({ hasText: name }).first()).toBeVisible();
  });

  test("fixture rows show Todo and canceled states from the prototype", async ({ page }) => {
    const seeded = await page.request.post("/api/tasks/test-visual-fixture");
    expect(seeded.ok(), await seeded.text()).toBe(true);

    await page.goto("/tasks");
    const todo = page.getByTestId("task-row").filter({ hasText: "Document GitHub App setup" });
    await expect(todo).toBeVisible();
    await expect(todo).toHaveAttribute("data-section", "todo");
    await expect(todo.getByTestId("task-status-todo")).toBeVisible();
    await expect(todo.getByTestId("task-status-todo").locator('[data-icon="circle"]')).toBeVisible();
    await expect(
      page.getByTestId("task-row").filter({ hasText: "Send daily task summary" }),
    ).toHaveAttribute("data-section", "todo");

    await page.getByTestId("tasks-filter").click();
    await page.getByTestId("tasks-filter-status-todo").click();
    await page.getByTestId("tasks-filter-done").click();
    await expect(page.getByTestId("tasks-filter")).toHaveAccessibleName("Filter tasks · Todo");
    await expect(todo).toBeVisible();
    await expect(page.getByTestId("task-row").filter({ hasText: "Write local development guide" })).toHaveCount(0);

    await page.getByTestId("tasks-filter").click();
    await page.getByTestId("tasks-filter-clear").click();
    await page.getByTestId("tasks-filter-done").click();

    await expandDoneGroups(page);
    const canceled = page.getByTestId("task-row").filter({ hasText: "Add legacy data export" });
    await expect(canceled).toBeVisible();
    await expect(canceled).toHaveAttribute("data-section", "canceled");
    await expect(canceled.getByTestId("task-status-canceled")).toBeVisible();
    await expect(canceled.locator(".t-body")).toHaveCSS("text-decoration-line", "line-through");

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{ shortTitle?: string | null; refNumber: number; status: string }>;
    };
    const legacy = payload.tasks.find((task) => task.shortTitle === "Add legacy data export");
    expect(legacy?.status).toBe("canceled");
    await page.goto(`/tasks/${legacy!.refNumber}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(
      page.getByTestId("task-loop-stepper").locator('[aria-current="step"] [data-icon="x-circle"]'),
    ).toBeVisible();
    const canceledStep = page.locator('[data-subtask-status="canceled"]').first();
    await expect(canceledStep).toBeVisible();
    await expect(canceledStep.locator(".t-body")).toHaveCSS("text-decoration-line", "line-through");
    await expect(canceledStep.locator('[data-icon="x-circle"]')).toBeVisible();
    const coding = page.getByTestId("task-loop-pr");
    await expect(page.getByRole("heading", { name: "Coding" })).toBeVisible();
    await expect(coding).toHaveAttribute("data-pr-state", "canceled");
    await expect(coding.locator(".t-body")).toHaveCSS("text-decoration-line", "line-through");
    await expect(coding.locator('[data-icon="x-circle"]')).toBeVisible();
    await expect(coding).toContainText("Canceled");

    const todoTask = payload.tasks.find((task) => task.shortTitle === "Document GitHub App setup");
    await page.goto(`/tasks/${todoTask!.refNumber}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    const todoCircle = page
      .getByTestId("task-loop-stepper")
      .locator('[aria-current="step"] [data-icon="circle"] circle');
    await expect(todoCircle).toBeVisible();
    await expect(todoCircle).toHaveCSS("fill", "none");
    await expect(todoCircle).not.toHaveCSS("stroke", "none");

    const listedSessions = await page.request.get("/api/tasks");
    const sessionTasks = (await listedSessions.json()) as {
      tasks: Array<{ shortTitle?: string | null; refNumber: number }>;
    };
    const openSession = sessionTasks.tasks.find((task) => task.shortTitle === "Match app to the prototype");
    await page.goto(`/tasks/${openSession!.refNumber}`);
    await expect(page.getByTestId("task-loop-pr")).toHaveAttribute("data-pr-state", "open");
    await expect(page.getByTestId("task-loop-pr")).toContainText("Open");
    await expect(page.getByTestId("task-loop-pr").locator('[data-icon="git-pull-request"]')).toBeVisible();

    const mergedSession = sessionTasks.tasks.find((task) => task.shortTitle === "Fix sign-in redirect");
    await page.goto(`/tasks/${mergedSession!.refNumber}`);
    const mergedRows = page.locator("[data-coding-session]");
    await expect(mergedRows).toHaveCount(3);
    await expect(mergedRows.nth(0)).toHaveAttribute("data-pr-state", "merged");
    await expect(mergedRows.nth(1)).toHaveAttribute("data-pr-state", "closed");
    await expect(mergedRows.nth(0).locator('[data-icon="git-merge"]')).toBeVisible();
    await expect(mergedRows.nth(1).locator('[data-icon="git-pull-request-closed"]')).toBeVisible();
  });

  test("fixture sections keep Needs you, In progress, Ready for review, then Todo", async ({
    page,
  }) => {
    const seeded = await page.request.post("/api/tasks/test-visual-fixture");
    expect(seeded.ok(), await seeded.text()).toBe(true);
    await page.goto("/tasks");
    const alpha = page.getByTestId("project-section").filter({ hasText: "busyboy-alpha" });
    await expect(alpha.locator('[data-testid="task-row"]:visible')).toHaveText([
      /Review local setup guide/,
      /Write local development guide/,
      /Match app to the prototype/,
      /Document GitHub App setup/,
    ]);
    await expect(alpha.locator('[data-testid="task-row"][data-section="needs_you"]')).toHaveCount(1);
    await expect(alpha.locator('[data-testid="task-row"][data-section="in_progress"]')).toHaveCount(1);
    await expect(alpha.locator('[data-testid="task-row"][data-section="ready_for_review"]')).toHaveCount(1);
    await expect(alpha.locator('[data-testid="task-row"][data-section="todo"]')).toHaveCount(1);
    await expect(
      alpha.getByTestId("task-row").filter({ hasText: "Document GitHub App setup" }).getByTestId("task-status-todo"),
    ).toBeVisible();
  });

  test("repo workspace tasks group under the short repo name", async ({ page }) => {
    const seeded = await page.request.post("/api/tasks/test-grouping-fixture");
    expect(seeded.ok(), await seeded.text()).toBe(true);
    await page.goto("/tasks");

    const project = page.getByTestId("project-section").filter({ hasText: "Launch site" });
    await expect(project.getByTestId("task-row").filter({ hasText: "Ship the launch checklist" })).toBeVisible();

    const repo = page.getByTestId("project-section").filter({
      has: page.getByTestId("project-heading").filter({ hasText: /^busyboy-alpha$/ }),
    });
    await expect(repo.getByTestId("task-row").filter({ hasText: "Update the alpha readme" })).toBeVisible();
    await expect(repo.getByTestId("task-row").filter({ hasText: "Open a repository pull request" })).toBeVisible();
    await expect(page.getByTestId("project-heading").filter({ hasText: "devjiwonchoi/busyboy-alpha" })).toHaveCount(0);

    const oneOff = page.getByTestId("project-section").filter({ hasText: "One-off tasks" });
    await expect(oneOff.getByTestId("task-row").filter({ hasText: "Send a one-off reminder" })).toBeVisible();
    await expect(page.getByTestId("project-heading").last()).toHaveText("One-off tasks");

    await page.getByTestId("tasks-filter").click();
    await page.getByTestId("tasks-filter-project").filter({ hasText: /^busyboy-alpha$/ }).click();
    await page.getByTestId("tasks-filter-done").click();
    await expect(page.getByTestId("project-heading")).toHaveText(["busyboy-alpha"]);
    await expect(page.getByTestId("task-row").filter({ hasText: "Send a one-off reminder" })).toHaveCount(0);
    await expect(page.getByTestId("task-row").filter({ hasText: "Ship the launch checklist" })).toHaveCount(0);
  });
});

test.describe("Task detail actions", () => {
  test.use({ githubConnected: false });

  test("a GitHub connect failure shows Connect GitHub instead of Retry", async ({ page }) => {
    const disconnected = await page.request.post("/api/github/test-disconnect");
    expect(disconnected.ok(), await disconnected.text()).toBe(true);
    const seeded = await page.request.post("/api/tasks/test-grouping-fixture");
    expect(seeded.ok(), await seeded.text()).toBe(true);
    const body = (await seeded.json()) as { connect: number };

    await page.goto(`/tasks/${body.connect}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page.getByTestId("task-loop-error")).toHaveText(
      "Connect GitHub to run this repository task.",
    );
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(page.getByTestId("task-retry")).toHaveCount(0);
    const action = page.getByTestId("task-primary-action");
    await expect(action).toHaveText("Connect GitHub");
    await expect(action).toHaveAttribute("href", "/api/github/install");
  });
});

test.describe("Tasks list screenshots", () => {
  test("captures running, needs-you, and exhausted states", async ({ page }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    await page.goto("/");
    await page.getByLabel("Message").fill(`Draft a checklist shot${stamp} __BUSYBOY_SLOW_TASK__`);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, `shot${stamp}`);
    await expect
      .poll(async () => (await taskByIntention(page, `shot${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("in_progress");
    const running = await taskByIntention(page, `shot${stamp}`);

    for (const viewport of [
      { name: "mobile", width: 390, height: 844 },
      { name: "desktop", width: 1280, height: 800 },
    ] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(`/tasks/${running!.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await shot(page, `tasks-detail-${viewport.name}-running.png`);
    }

    await page.goto("/");
    await page.getByLabel("Message").fill(`Write a PR that documents reviewshot ${stamp}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(async () => (await taskByIntention(page, `reviewshot ${stamp}`))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("ready_for_review");
    const review = await taskByIntention(page, `reviewshot ${stamp}`);

    await page.getByLabel("Message").fill(`Draft a checklist failshot ${stamp} __BUSYBOY_FORCE_WORKER_ERROR__`);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, `failshot ${stamp}`);
    await expect
      .poll(async () => (await taskByIntention(page, `failshot ${stamp}`))?.status ?? "", {
        timeout: 60_000,
      })
      .toBe("needs_you");
    await expect
      .poll(async () => (await taskByIntention(page, `failshot ${stamp}`))?.needsYouKind ?? "", {
        timeout: 20_000,
      })
      .toBe("retry");
    const failed = await taskByIntention(page, `failshot ${stamp}`);

    for (const viewport of [
      { name: "mobile", width: 390, height: 844 },
      { name: "desktop", width: 1280, height: 800 },
    ] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/tasks?view=all");
      await expect(page.getByTestId("tasks-screen")).toBeVisible();
      await expect(page.getByTestId("project-section").first()).toBeVisible();
      await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
      await shot(page, `tasks-list-${viewport.name}-running.png`);
      await shot(page, `tasks-list-${viewport.name}-needs-you.png`);
      await shot(page, `tasks-list-${viewport.name}-exhausted.png`);

      await page.goto(`/tasks/${review!.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await expect(page.getByTestId("task-primary-action")).toHaveText("Review PR");
      await shot(page, `tasks-detail-${viewport.name}-needs-you.png`);

      await page.goto(`/tasks/${failed!.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      const action = page.getByTestId("task-primary-action");
      await expect(page.getByTestId("task-retry")).toHaveCount(0);
      await expect(action).toBeVisible();
      await expect(action).toHaveText("Keep going with a smaller goal");
      await expect(
        page.getByTestId("task-detail").getByText("This task got stuck"),
      ).toBeVisible();
      await shot(page, `tasks-detail-${viewport.name}-exhausted.png`);
    }
  });
});
