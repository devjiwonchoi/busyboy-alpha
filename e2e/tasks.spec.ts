import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForTaskAndApprove } from "./approve-pending";
import { resetE2eUserState } from "./reset-state";

const testApiHeaders = {
  "x-test-user-id": "tester",
  "Cache-Control": "no-cache",
};

type ListedProject = { id: string; name: string };
type ListedTask = {
  id: string;
  intention: string;
  status: string;
  projectId?: string | null;
};

async function listProjects(page: Page): Promise<ListedProject[]> {
  const listed = await page.request.get(`/api/projects?ts=${Date.now()}`, {
    headers: testApiHeaders,
  });
  expect(listed.ok()).toBe(true);
  const payload = (await listed.json()) as { projects?: ListedProject[] };
  return payload.projects ?? [];
}

async function listTasks(page: Page): Promise<ListedTask[]> {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, {
    headers: testApiHeaders,
  });
  expect(listed.ok()).toBe(true);
  const payload = (await listed.json()) as { tasks?: ListedTask[] };
  return payload.tasks ?? [];
}

async function holdTasksMatching(page: Page, needle: string) {
  for (const task of await listTasks(page)) {
    if (!task.intention.includes(needle)) continue;
    if (
      task.status !== "needs_you" &&
      task.status !== "in_progress" &&
      task.status !== "ready_for_review"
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

async function revealScopedTaskRow(scope: Locator, title: string) {
  const row = scope.getByTestId("task-row").filter({ hasText: title });
  await expect
    .poll(
      async () => {
        if ((await row.count()) > 0) return true;
        const doneToggle = scope.getByTestId("closed-toggle");
        if ((await doneToggle.count()) === 0) return false;
        if (await scope.getByTestId("done-tasks-list").count()) {
          return (await row.count()) > 0;
        }
        await doneToggle.click();
        return (await row.count()) > 0;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  await expect(row).toBeVisible();
  return row;
}

async function assertTasksViews(page: Page) {
  const stamp = Date.now();
  const project = `TasksPage${stamp}`;
  const standalone = `TasksAlone${stamp}`;

  await page.goto("/");
  await page.getByLabel("Message").fill(`Start a project: ${project}`);
  await page.getByRole("button", { name: "Send" }).click();
  const plan = page.getByTestId("project-plan-card").filter({ hasText: project });
  await expect(plan).toBeVisible({ timeout: 45_000 });
  const approve = plan.getByTestId("project-plan-approve");
  const decided = plan.getByTestId("project-plan-decided");
  await expect(approve.or(decided)).toBeVisible({ timeout: 45_000 });
  if (await approve.isVisible()) {
    await approve.click();
  }
  await expect(decided).toContainText("Approved", {
    timeout: 45_000,
  });

  await page.getByLabel("Message").fill(`Draft a checklist ${standalone}`);
  await page.getByRole("button", { name: "Send" }).click();
  await waitForTaskAndApprove(page, standalone);
  await holdTasksMatching(page, standalone);

  let projectId = "";
  let projectTaskTitle = "";
  await expect
    .poll(
      async () => {
        const listedProject = (await listProjects(page)).find((row) => row.name === project);
        if (!listedProject) return "";
        const listedTask = (await listTasks(page)).find(
          (task) => task.projectId === listedProject.id,
        );
        if (!listedTask) return "";
        projectId = listedProject.id;
        projectTaskTitle = listedTask.intention.split("\n")[0] ?? listedTask.intention;
        return listedTask.id;
      },
      { timeout: 45_000 },
    )
    .not.toBe("");

  await page.goto("/tasks");
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
  await expect(page.getByTestId("tasks-view-projects")).toHaveAttribute(
    "aria-current",
    "page",
  );
  const projectRow = page.locator(
    `[data-testid="project-row"][data-project-id="${projectId}"]`,
  );
  await expect(projectRow).toBeVisible({ timeout: 45_000 });
  await expect(projectRow).toHaveAttribute("href", `/projects/${projectId}`);
  const projectGroup = page.locator(
    `[data-testid="project-group"][data-project-id="${projectId}"]`,
  );
  const projectTask = await revealScopedTaskRow(projectGroup, projectTaskTitle);
  await expect(projectTask).toHaveAttribute("href", /\/tasks\//);
  await projectTask.click();
  await expect(page.getByTestId("task-detail")).toBeVisible();

  await page.goto("/tasks?view=projects");
  await projectRow.click();
  await expect(page.getByTestId("project-screen")).toBeVisible();

  await page.goto("/tasks?view=all");
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
  await expect(page.getByTestId("tasks-view-all")).toHaveAttribute("aria-current", "page");
  const allList = page.getByTestId("tasks-list");
  await expect(allList).toBeVisible();
  const standaloneRow = await revealScopedTaskRow(allList, standalone);
  await expect(standaloneRow).toHaveAttribute("href", /\/tasks\//);
  const openRows = allList.locator(":scope > ul").getByTestId("task-row");
  const states = await openRows.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-status") ?? ""),
  );
  const rank = (status: string) =>
    status === "needs_you" || status === "ready_for_review"
      ? 0
      : status === "in_progress"
        ? 1
        : status === "todo"
          ? 2
          : 3;
  for (let index = 1; index < states.length; index += 1) {
    expect(rank(states[index]!)).toBeGreaterThanOrEqual(rank(states[index - 1]!));
  }
  await standaloneRow.click();
  await expect(page.getByTestId("task-detail")).toBeVisible();

  await holdTasksMatching(page, standalone);
  await holdTasksMatching(page, project);
}

test.describe("Tasks page 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("Projects and All views render and link", async ({ page }) => {
    test.setTimeout(120_000);
    await assertTasksViews(page);
  });
});

test.describe("Tasks page desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("desktop Projects and All views render and link", async ({ page }) => {
    test.setTimeout(120_000);
    await assertTasksViews(page);
  });
});
