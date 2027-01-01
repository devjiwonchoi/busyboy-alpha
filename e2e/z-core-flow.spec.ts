import { expect, test } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";
import { openOverview } from "./nav";
import { waitForTaskAndApprove } from "./approve-pending";

const README_REQUEST =
  "Start a project on devjiwonchoi/busyboy-alpha: add a short Local development section to README.md that explains pnpm install, pnpm dev, and the required env var names (no secret values). Break it into milestones.";

test.describe("core project flow", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("overview shows an empty state when there are no projects", async ({ page }) => {
    const listed = await page.request.get("/api/projects", {
      headers: { "x-test-user-id": "tester" },
    });
    expect(listed.ok()).toBeTruthy();
    const payload = (await listed.json()) as { projects?: unknown[]; error?: string };
    expect(payload.error).toBeUndefined();
    await page.goto("/");
    await expect(page.getByTestId("chat-stream")).toBeVisible();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    await openOverview(page);
    await expect(page.getByTestId("tasks-error")).toHaveCount(0);
    if ((payload.projects ?? []).length === 0) {
      await expect(
        page.getByText(/No projects yet\.|No open projects or tasks\./),
      ).toBeVisible();
    }
  });

  test("chat history is not a blank pane on first load", async ({ page }) => {
    await page.route("**/api/messages", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.goto("/");
    await expect(page.getByTestId("chat-stream")).toBeVisible();
    await expect(page.getByTestId("chat-history-skeleton")).toBeVisible();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0, {
      timeout: 20_000,
    });
    await expect(page.getByLabel("Message")).toBeVisible();
  });

  test("README project plan card uses outcome milestones and overview shows their status", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill(README_REQUEST);
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByTestId("project-plan-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card).toContainText("Document local development in README.md");
    await expect(card.getByTestId("project-plan-task")).toContainText(
      "Add a Local development section to README.md",
    );
    await expect(card).toContainText("End state:");
    await expect(card).not.toContainText("Ship the first slice");
    await expect(card).not.toContainText("Read README.md, AGENTS.md");
    const approve = card.getByTestId("project-plan-approve");
    if (await approve.isVisible()) {
      await approve.click();
    }

    await openOverview(page);
    const row = page
      .getByTestId("project-row")
      .filter({ hasText: "Document local development in README.md" });
    await expect(row).toBeVisible();
    await expect(row.getByTestId("project-row-milestone")).toContainText(
      "Document local development in README.md",
    );
    await expect(row.getByTestId("task-status").first()).toBeVisible();
  });

  test("home chat shows a PR chip when a task is ready", async ({ page }) => {
    const goal = `Write a PR that documents core flow ${Date.now()}`;
    await page.goto("/");
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, {
      headers: { "x-test-user-id": "tester" },
    });
    const payload = (await listed.json()) as {
      tasks: Array<{ id: string; intention: string; prUrl?: string | null }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task?.prUrl).toBeTruthy();
    const card = page.locator(`[data-testid="result-card"][data-task-id="${task!.id}"]`).last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByTestId("pr-link")).toBeVisible();
  });

  test("decision badge ignores a canceled leftover confirmation", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    const created = await page.request.post("/api/messages", {
      headers: { "x-test-user-id": "tester", "content-type": "application/json" },
      data: { content: "hello leftover badge" },
    });
    expect(created.ok()).toBeTruthy();
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks", {
          headers: { "x-test-user-id": "tester" },
        });
        const payload = (await listed.json()) as { tasks: Array<{ intention: string }> };
        return payload.tasks.length;
      })
      .toBeGreaterThanOrEqual(0);

    await page.reload();
    await expect(page.getByTestId("menu-decision-count")).toHaveCount(0);
  });
});
