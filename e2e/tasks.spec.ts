import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForTaskAndApprove } from "./approve-pending";
import { openMenu } from "./nav";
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

async function createNeedsYouTask(page: Page, title: string) {
  await page.goto("/");
  await page.getByLabel("Message").fill(`Draft a checklist ${title}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect
    .poll(
      async () => {
        const listed = (await listTasks(page)).find((task) =>
          task.intention.includes(title),
        );
        return listed?.status ?? "";
      },
      { timeout: 45_000 },
    )
    .toBe("needs_you");
}

async function createProjectWithTask(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Message").fill(`Start a project: ${name}`);
  await page.getByRole("button", { name: "Send" }).click();
  const plan = page.getByTestId("project-plan-card").filter({ hasText: name });
  await expect(plan).toBeVisible({ timeout: 45_000 });
  const approve = plan.getByTestId("project-plan-approve");
  const decided = plan.getByTestId("project-plan-decided");
  await expect(approve.or(decided)).toBeVisible({ timeout: 45_000 });
  if (await approve.isVisible()) {
    await approve.click();
  }
  await expect(decided).toContainText("Approved", { timeout: 45_000 });

  let projectId = "";
  let taskTitle = "";
  let taskId = "";
  await expect
    .poll(
      async () => {
        const listedProject = (await listProjects(page)).find((row) => row.name === name);
        if (!listedProject) return "";
        const listedTask = (await listTasks(page)).find(
          (task) => task.projectId === listedProject.id,
        );
        if (!listedTask) return "";
        projectId = listedProject.id;
        taskId = listedTask.id;
        taskTitle = listedTask.intention.split("\n")[0] ?? listedTask.intention;
        return listedTask.id;
      },
      { timeout: 45_000 },
    )
    .not.toBe("");
  return { projectId, taskId, taskTitle };
}

test.describe("Tasks page prod regressions 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("hard reload waits through a slow list load without a false timeout", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const title = `SlowLoad${Date.now()}`;
    await createNeedsYouTask(page, title);
    await holdTasksMatching(page, title);

    const delayTasks = (url: URL) => url.pathname === "/api/tasks";
    await page.route(delayTasks, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 13_500));
      await route.fallback();
    });

    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-loading")).toBeVisible();
    await expect(page.getByTestId("tasks-error")).toHaveCount(0);
    const screen = page.getByTestId("tasks-screen");
    await expect(
      screen.getByTestId("task-row").filter({ hasText: title }),
    ).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("tasks-error")).toHaveCount(0);
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    await page.unroute(delayTasks);
  });

  test("a real list failure stays visible with Retry", async ({ page }) => {
    await page.route("**/api/tasks", async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await route.abort("timedout");
    });
    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-error")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("tasks-error")).toContainText(/timed out|Could not load|Try again/i);
    await expect(page.getByTestId("tasks-retry")).toBeVisible();
    await page.unroute("**/api/tasks");
    await page.getByTestId("tasks-retry").click();
    await expect(page.getByTestId("tasks-error")).toHaveCount(0);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
  });

  test("reload keeps the loading state until the full list is ready", async ({
    page,
  }) => {
    const stamp = Date.now();
    const project = `Flash${stamp}`;
    const standalone = `FlashAlone${stamp}`;
    const created = await createProjectWithTask(page, project);
    await createNeedsYouTask(page, standalone);
    await holdTasksMatching(page, standalone);

    const delayLists = (url: URL) =>
      url.pathname === "/api/tasks" || url.pathname === "/api/projects";
    await page.route(delayLists, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await route.fallback();
    });

    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-loading")).toBeVisible();
    await expect(page.getByTestId("task-row")).toHaveCount(0);
    await expect(page.getByTestId("standalone-tasks")).toHaveCount(0);
    const group = page.locator(
      `[data-testid="project-group"][data-project-id="${created.projectId}"]`,
    );
    await expect(group).toBeVisible({ timeout: 20_000 });
    await expect(
      group.getByTestId("task-row").filter({ hasText: created.taskTitle }),
    ).toBeVisible();
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    await page.unroute(delayLists);
    await holdTasksMatching(page, project);
  });

  test("sidebar Needs You count matches tasks labeled Needs you", async ({
    page,
  }) => {
    const title = `NeedsCount${Date.now()}`;
    await createNeedsYouTask(page, title);
    await page.goto("/tasks");
    const screen = page.getByTestId("tasks-screen");
    const row = screen.getByTestId("task-row").filter({ hasText: title });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.getByTestId("task-row-state")).toHaveText("Needs you");
    const listedNeedsYou = (await listTasks(page)).filter(
      (task) => task.status === "needs_you" || task.status === "ready_for_review",
    ).length;
    expect(listedNeedsYou).toBeGreaterThan(0);
    await openMenu(page);
    await expect(page.getByTestId("needs-you-count")).toHaveText(
      `${listedNeedsYou} Needs You`,
    );
    await holdTasksMatching(page, title);
  });

  test("mobile Tasks chrome matches the v6 structure", async ({ page }) => {
    const stamp = Date.now();
    const project = `Struct${stamp}`;
    const created = await createProjectWithTask(page, project);
    await page.goto("/tasks");
    const screen = page.getByTestId("tasks-screen");
    await expect(page.getByTestId("app-header-title")).toHaveText("Tasks");
    await expect(page.getByTestId("open-menu")).toBeVisible();
    await expect(page.getByTestId("tasks-back")).toHaveCount(0);
    await expect(page.getByLabel("Message")).toHaveCount(0);

    const heading = screen.getByRole("heading", { name: "Tasks" });
    const viewSwitch = screen.getByRole("navigation", { name: "Task views" });
    const headingBox = await heading.boundingBox();
    const switchBox = await viewSwitch.boundingBox();
    expect(headingBox).toBeTruthy();
    expect(switchBox).toBeTruthy();
    expect(switchBox!.y).toBeGreaterThan(headingBox!.y + headingBox!.height - 1);
    expect(switchBox!.width).toBeGreaterThan(280);

    const group = page.locator(
      `[data-testid="project-group"][data-project-id="${created.projectId}"]`,
    );
    await expect(group.getByTestId("project-progress")).toHaveText(/\d+\/\d+/);
    const title = await revealScopedTaskRow(group, created.taskTitle);
    const titleStyle = await title.locator("span").first().evaluate((node) => {
      const style = getComputedStyle(node);
      return { overflow: style.overflow, textOverflow: style.textOverflow, whiteSpace: style.whiteSpace };
    });
    expect(titleStyle.textOverflow).not.toBe("ellipsis");
    expect(titleStyle.whiteSpace).not.toBe("nowrap");

    await holdTasksMatching(page, project);
  });

  test("done tasks collapse inside their project group", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    const project = `DoneGroup${stamp}`;
    const created = await createProjectWithTask(page, project);
    const current = (await listTasks(page)).find((task) => task.id === created.taskId);
    if (current?.status === "needs_you") {
      const approved = await page.request.post(`/api/tasks/${created.taskId}/confirm`, {
        headers: testApiHeaders,
        data: { action: "approve" },
      });
      expect(approved.ok()).toBe(true);
    }
    await expect
      .poll(
        async () =>
          (await listTasks(page)).find((task) => task.id === created.taskId)?.status ?? "",
        { timeout: 45_000 },
      )
      .toBe("done");

    await page.goto("/tasks");
    const group = page.locator(
      `[data-testid="project-group"][data-project-id="${created.projectId}"]`,
    );
    await expect(group).toBeVisible({ timeout: 20_000 });
    await expect(group.getByTestId("task-row").filter({ hasText: created.taskTitle })).toHaveCount(0);
    const doneToggle = group.getByTestId("closed-toggle");
    await expect(doneToggle).toBeVisible();
    await expect(doneToggle).toHaveText(/\d+ done/);
    const other = page.getByTestId("standalone-tasks");
    if ((await other.count()) > 0) {
      await expect(
        other.getByTestId("task-row").filter({ hasText: created.taskTitle }),
      ).toHaveCount(0);
    }
    await doneToggle.click();
    await expect(
      group.getByTestId("done-tasks-list").getByTestId("task-row").filter({
        hasText: created.taskTitle,
      }),
    ).toBeVisible();
  });
});

test.describe("Tasks page settings and desktop structure", () => {
  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("settings puts Memory and Usage above collapsed model lists", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings");
    const settings = page.getByTestId("settings-screen");
    await expect(settings).toBeVisible();
    const memory = settings.getByTestId("settings-memory-link");
    const usage = settings.getByTestId("settings-usage-link");
    const models = settings.getByTestId("main-model-toggle");
    await expect(memory).toBeVisible();
    await expect(usage).toBeVisible();
    await expect(models).toBeVisible();
    await expect(settings.getByTestId("main-model-option")).toHaveCount(0);
    const memoryBox = await memory.boundingBox();
    const modelBox = await models.boundingBox();
    expect(memoryBox).toBeTruthy();
    expect(modelBox).toBeTruthy();
    expect(memoryBox!.y).toBeLessThan(modelBox!.y);
    await models.click();
    await expect(settings.getByTestId("main-model-option").first()).toBeVisible();
  });

  test("desktop Tasks list is wide and puts status on the right", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const title = `WideRow${Date.now()}`;
    await page.goto("/");
    await page.getByLabel("Message").fill(`Draft a checklist ${title}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(
        async () =>
          (await listTasks(page)).some((task) => task.intention.includes(title)),
        { timeout: 45_000 },
      )
      .toBe(true);
    await page.goto("/tasks?view=all");
    const screen = page.getByTestId("tasks-screen");
    await expect(screen).toBeVisible();
    await expect(page.getByLabel("Message")).toHaveCount(0);
    await expect(page.getByTestId("app-header")).toHaveCount(0);
    const list = screen.getByTestId("tasks-list");
    const doneToggle = screen.getByTestId("closed-toggle");
    const row = screen.getByTestId("task-row").filter({ hasText: title });
    await expect
      .poll(async () => {
        if ((await row.count()) > 0) return true;
        if ((await doneToggle.count()) === 0) return false;
        await doneToggle.click();
        return (await row.count()) > 0;
      })
      .toBe(true);
    await expect(row).toBeVisible();
    const listBox = await (await list.count() ? list : screen).boundingBox();
    expect(listBox).toBeTruthy();
    expect(listBox!.width).toBeGreaterThan(760);
    const titleBox = await row.locator("span").first().boundingBox();
    const stateBox = await row.getByTestId("task-row-state").boundingBox();
    expect(titleBox).toBeTruthy();
    expect(stateBox).toBeTruthy();
    expect(stateBox!.x).toBeGreaterThan(titleBox!.x + 40);
    await holdTasksMatching(page, title);
  });
});
