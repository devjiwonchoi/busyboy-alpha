import { expect, test, type Locator, type Page } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";

async function visibleTaskRow(scope: Locator) {
  const openRow = scope.getByTestId("task-row").first();
  if ((await openRow.count()) > 0) {
    return openRow;
  }
  const doneToggle = scope.getByTestId("closed-toggle");
  await expect(doneToggle).toBeVisible();
  await doneToggle.click();
  await expect(scope.getByTestId("done-tasks-list")).toBeVisible();
  return scope.getByTestId("task-row").first();
}

async function assertTasksViews(page: Page) {
  const stamp = Date.now();
  const project = `TasksPage${stamp}`;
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

  await page.goto("/tasks");
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  await expect(page.getByTestId("tasks-view-projects")).toHaveAttribute(
    "aria-current",
    "page",
  );
  const projectRow = page.getByTestId("project-row").filter({ hasText: project });
  await expect(projectRow).toBeVisible({ timeout: 45_000 });
  await expect(projectRow).toHaveAttribute("href", /\/projects\//);
  const projectGroup = page.getByTestId("project-group").filter({ hasText: project });
  const projectTask = await visibleTaskRow(projectGroup);
  await expect(projectTask).toBeVisible();
  await expect(projectTask).toHaveAttribute("href", /\/tasks\//);
  await projectTask.click();
  await expect(page.getByTestId("task-detail")).toBeVisible();

  await page.goto("/tasks?view=projects");
  await projectRow.click();
  await expect(page.getByTestId("project-screen")).toBeVisible();

  await page.goto("/tasks?view=all");
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  await expect(page.getByTestId("tasks-view-all")).toHaveAttribute("aria-current", "page");
  const allList = page.getByTestId("tasks-list");
  await expect(allList).toBeVisible();
  const allRow = await visibleTaskRow(allList);
  await expect(allRow).toBeVisible();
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
  await allRow.click();
  await expect(page.getByTestId("task-detail")).toBeVisible();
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
