import { expect, test, type Locator, type Page } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";
import { openMenu, openOverview, openSettings } from "./nav";

async function expectAnchor(locator: Locator, href: string | RegExp) {
  await expect(locator).toBeVisible();
  expect(await locator.evaluate((node) => node.tagName)).toBe("A");
  await expect(locator).toHaveAttribute("href", href);
}

async function expectPointerCursor(locator: Locator) {
  await locator.hover();
  const cursor = await locator.evaluate((node) => getComputedStyle(node).cursor);
  expect(cursor).toBe("pointer");
}

async function approveRoadmap(page: Page, name: string) {
  const card = page.getByTestId("project-plan-card").filter({ hasText: name });
  const approve = card.getByTestId("project-plan-approve");
  const decided = card.getByTestId("project-plan-decided");
  await expect(approve.or(decided)).toBeVisible({ timeout: 45_000 });
  if (await approve.isVisible()) {
    await approve.click();
  }
  await expect(decided).toContainText("Approved", { timeout: 45_000 });
}

async function revealTaskRow(page: Page, stamp: number) {
  await page.goto("/tasks?view=all");
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  const taskRow = page.getByTestId("task-row").filter({ hasText: `task${stamp}` });
  await expect
    .poll(
      async () => {
        if ((await taskRow.count()) > 0) return true;
        const doneToggle = page.getByTestId("closed-toggle");
        if ((await doneToggle.count()) === 0) return false;
        if ((await page.getByTestId("done-tasks-list").count()) > 0) {
          return (await taskRow.count()) > 0;
        }
        await doneToggle.click();
        return (await taskRow.count()) > 0;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await expect(taskRow).toBeVisible();
  return taskRow;
}

test.describe("navigation links", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("drawer items, rows, and Back are anchors with pointer hover", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const projectName = `NavLink${stamp}`;
    const taskGoal = `Draft a nav link note task${stamp}`;

    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();

    await openMenu(page);
    const drawerItems: Array<[string, string]> = [
      ["drawer-chat", "/"],
      ["drawer-tasks", "/tasks"],
      ["settings-link", "/settings"],
    ];
    for (const [testId, href] of drawerItems) {
      const item = page.getByTestId(testId);
      await expectAnchor(item, href);
      await expectPointerCursor(item);
    }

    await page.getByTestId("drawer-tasks").click();
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("open-menu")).toBeVisible();

    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    const capabilities = page.getByTestId("settings-capabilities-link");
    await expectAnchor(capabilities, "/settings/capabilities");
    await expectPointerCursor(capabilities);
    const settingsBack = page.getByTestId("settings-back");
    await expectAnchor(settingsBack, "/");
    await settingsBack.click();
    await expect(page).toHaveURL(/\/$/);

    await page.getByLabel("Message").fill(`Start a project: ${projectName}`);
    await page.getByRole("button", { name: "Send" }).click();
    await approveRoadmap(page, projectName);

    await page.goto("/tasks");
    const projectRow = page.getByTestId("project-row").filter({ hasText: projectName });
    await expect(projectRow).toBeVisible();
    const projectHref = await projectRow.getAttribute("href");
    expect(projectHref).toMatch(/^\/projects\/.+/);
    await expectAnchor(projectRow, projectHref ?? "");
    await expectPointerCursor(projectRow);
    await projectRow.click();
    await expect(page).toHaveURL(new RegExp(`${projectHref}$`));
    await expect(page.getByTestId("project-screen")).toBeVisible();

    const projectTask = page.getByTestId("project-task-row").first();
    await expect(projectTask).toBeVisible();
    const taskHref = await projectTask.getAttribute("href");
    expect(taskHref).toMatch(/^\/tasks\/.+/);
    await expectAnchor(projectTask, taskHref ?? "");
    await expectPointerCursor(projectTask);
    await projectTask.click();
    await expect(page).toHaveURL(new RegExp(`${taskHref}$`));
    await expect(page.getByTestId("task-detail")).toBeVisible();
    const projectTaskBack = page.getByTestId("detail-back");
    await expectAnchor(projectTaskBack, "/tasks");
    await projectTaskBack.click();
    await expect(page).toHaveURL(/\/tasks$/);

    await page.goto("/");
    await openMenu(page);
    await expect(page.getByText("Recent threads")).toHaveCount(0);
    await expect(page.getByTestId("drawer-project")).toHaveCount(0);
    await expect(page.getByTestId("drawer-chat")).toBeVisible();
    await expect(page.getByTestId("drawer-tasks")).toBeVisible();
    await expect(page.getByTestId("settings-link")).toBeVisible();
    await expect(page.getByTestId("memory-link")).toHaveCount(0);
    await expect(page.getByTestId("usage-link")).toHaveCount(0);

    await page.goto("/");
    await page.getByLabel("Message").fill(taskGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, taskGoal);
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        if (!listed.ok()) return false;
        const payload = (await listed.json()) as {
          tasks?: Array<{ intention: string }>;
        };
        return (payload.tasks ?? []).some((task) => task.intention.includes(`task${stamp}`));
      })
      .toBe(true);

    const taskRow = await revealTaskRow(page, stamp);
    const rowHref = await taskRow.getAttribute("href");
    expect(rowHref).toMatch(/^\/tasks\/.+/);
    await expectAnchor(taskRow, rowHref ?? "");
    await expectPointerCursor(taskRow);
    await taskRow.click();
    await expect(page).toHaveURL(new RegExp(`${rowHref}$`));
    await expect(page.getByTestId("task-detail")).toBeVisible();

    const detailBack = page.getByTestId("detail-back");
    await expectAnchor(detailBack, "/tasks");
    await expectPointerCursor(detailBack);
    await detailBack.click();
    await expect(page).toHaveURL(/\/tasks/);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();

    await openOverview(page);
    const overviewProject = page.getByTestId("project-row").filter({ hasText: projectName });
    await expect(overviewProject).toBeVisible();
    await expectAnchor(overviewProject, projectHref ?? "");
  });

  test("drawer stays Chat, Tasks, and Settings with no project rows", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const projectName = `DrawerWork${stamp}`;

    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.getByLabel("Message").fill(`Start a project: ${projectName}`);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("project-plan-card").filter({ hasText: projectName });
    await expect(card).toBeVisible({ timeout: 45_000 });
    await approveRoadmap(page, projectName);

    await page.goto("/");
    await openMenu(page);
    await expect(page.getByText("Recent threads")).toHaveCount(0);
    await expect(page.getByTestId("drawer-project")).toHaveCount(0);
    await expect(page.getByTestId("drawer-chat")).toHaveText("Chat");
    await expect(page.getByTestId("drawer-tasks")).toHaveText("Tasks");
    await expect(page.getByTestId("settings-link")).toHaveText("Settings");
    await expect(page.getByTestId("memory-link")).toHaveCount(0);
    await expect(page.getByTestId("usage-link")).toHaveCount(0);
    await expect(page.getByTestId("drawer-overview")).toHaveCount(0);
    const tasksLink = page.getByTestId("drawer-tasks");
    await expectAnchor(tasksLink, "/tasks");
    await expectPointerCursor(tasksLink);
    await tasksLink.click();
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    const projectRow = page.getByTestId("project-row").filter({ hasText: projectName });
    await expect(projectRow).toBeVisible();
    await projectRow.click();
    await expect(page.getByTestId("project-screen")).toBeVisible();
  });
});
