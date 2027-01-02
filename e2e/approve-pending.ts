import { expect, type Page } from "@playwright/test";

const headers = {
  "Cache-Control": "no-cache",
};

type ListedTask = {
  id: string;
  intention: string;
  status: string;
  loopError?: string | null;
  result?: string | null;
};

async function listTasks(page: Page): Promise<ListedTask[]> {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
  if (!listed.ok()) return [];
  const payload = (await listed.json()) as { tasks?: ListedTask[] };
  return payload.tasks ?? [];
}

async function clickVisibleApprove(page: Page, task: ListedTask) {
  const card = page.locator(
    `[data-testid="confirmation-card"][data-task-id="${task.id}"]`,
  );
  const approve = card.getByTestId("confirm-approve");
  if (await approve.isVisible().catch(() => false)) {
    await approve.click();
    return true;
  }
  const fallback = page.getByTestId("confirm-approve").last();
  if (await fallback.isVisible().catch(() => false)) {
    await fallback.click();
    return true;
  }
  return false;
}

async function clickApproveIfNeeded(
  page: Page,
  task: ListedTask,
  reloadIfCardStuck: { done: boolean },
) {
  if (task.status !== "needs_you") return true;
  if (await clickVisibleApprove(page, task)) return true;
  const card = page.locator(
    `[data-testid="confirmation-card"][data-task-id="${task.id}"]`,
  );
  if (!reloadIfCardStuck.done && (await card.isVisible().catch(() => false))) {
    reloadIfCardStuck.done = true;
    await page.reload();
    await expect(card.getByTestId("confirm-approve")).toBeVisible({ timeout: 20_000 });
    await card.getByTestId("confirm-approve").click();
    return true;
  }
  return false;
}

function taskStarted(task: ListedTask) {
  if (
    task.status === "in_progress" ||
    task.status === "done" ||
    task.status === "ready_for_review" ||
    task.status === "todo" ||
    task.status === "failed"
  ) {
    return true;
  }
  return task.status === "needs_you" && Boolean(task.loopError || task.result);
}

export async function beginTaskApproval(page: Page, needle: string, timeout = 45_000) {
  let approveClicked = false;
  const reloadIfCardStuck = { done: false };
  await expect
    .poll(async () => {
      const task = (await listTasks(page)).find((row) =>
        row.intention.includes(needle),
      );
      if (!task) return "";
      if (
        task.status === "needs_you" &&
        !approveClicked &&
        !task.result &&
        !task.loopError
      ) {
        approveClicked = await clickApproveIfNeeded(page, task, reloadIfCardStuck);
      }
      return task.status;
    }, { timeout })
    .not.toBe("");
}

export async function waitForTaskAndApprove(
  page: Page,
  needle: string,
  timeout = 45_000,
) {
  let approveClicked = false;
  const reloadIfCardStuck = { done: false };
  await expect
    .poll(async () => {
      const task = (await listTasks(page)).find((row) =>
        row.intention.includes(needle),
      );
      if (!task) return "";
      if (task.status === "needs_you" && !approveClicked && !task.result && !task.loopError) {
        approveClicked = await clickApproveIfNeeded(page, task, reloadIfCardStuck);
        return "";
      }
      return taskStarted(task) ? task.status : "";
    }, { timeout })
    .not.toBe("");
}
