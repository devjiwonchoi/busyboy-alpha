import { expect, type Page } from "@playwright/test";

async function waitForTasksList(page: Page) {
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
  await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
  await expect(
    page
      .getByTestId("project-section")
      .first()
      .or(page.getByTestId("tasks-empty"))
      .or(page.getByTestId("tasks-error")),
  ).toBeVisible();
}

export async function expandDoneGroups(page: Page) {
  await waitForTasksList(page);
  const toggles = page.getByTestId("done-toggle");
  const count = await toggles.count();
  for (let index = 0; index < count; index += 1) {
    const toggle = toggles.nth(index);
    if ((await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
    }
  }
}

export async function expectTaskRow(page: Page, text: string | RegExp) {
  await waitForTasksList(page);
  const row = page.getByTestId("task-row").filter({ hasText: text }).first();
  await expect(async () => {
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      await expandDoneGroups(page);
    }
    await expect(row).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  return row;
}
