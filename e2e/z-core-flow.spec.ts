import { expect, test } from "./fixtures";
import { openOverview } from "./nav";
import { waitForTaskAndApprove } from "./approve-pending";

const README_REQUEST =
  "Start a project on devjiwonchoi/busyboy-alpha: add a short Local development section to README.md that explains pnpm install, pnpm dev, and the required env var names (no secret values). Break it into milestones.";

test.describe("core project flow", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("overview shows an empty state when there are no projects", async ({ page }) => {
    const listed = await page.request.get("/api/projects", {
      headers: { "Cache-Control": "no-cache" },
    });
    expect(listed.ok()).toBeTruthy();
    const payload = (await listed.json()) as { projects?: unknown[]; error?: string };
    expect(payload.error).toBeUndefined();
    const listedTasks = await page.request.get("/api/tasks", {
      headers: { "Cache-Control": "no-cache" },
    });
    expect(listedTasks.ok()).toBeTruthy();
    const taskPayload = (await listedTasks.json()) as { tasks?: unknown[] };
    expect(payload.projects ?? []).toEqual([]);
    expect(taskPayload.tasks ?? []).toEqual([]);
    await page.goto("/");
    await expect(page.getByTestId("chat-stream")).toBeVisible();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    await openOverview(page);
    await expect(page.getByTestId("tasks-error")).toHaveCount(0);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("needs-you-clear")).toHaveText("All clear");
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
    await expect(page.getByTestId("chat-stream")).not.toBeEmpty();
  });

  test("failed chat history shows a retry instead of a blank pane", async ({ page }) => {
    await page.route("**/api/messages", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "unavailable" }),
      });
    });
    await page.goto("/");
    await expect(page.getByTestId("chat-history-error")).toBeVisible();
    await expect(page.getByTestId("chat-history-retry")).toBeVisible();
    await expect(page.getByTestId("chat-stream")).toContainText("Could not load chat");
    await page.unroute("**/api/messages");
    await expect
      .poll(
        async () => {
          if ((await page.getByTestId("chat-history-error").count()) === 0) {
            return true;
          }
          const retry = page.getByTestId("chat-history-retry");
          if (await retry.isVisible()) {
            await retry.click({ timeout: 2_000 }).catch(() => undefined);
          }
          return (await page.getByTestId("chat-history-error").count()) === 0;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    await expect(page.getByLabel("Message")).toBeVisible();
  });

  test("overview timeout shows a retryable error instead of signal timed out", async ({
    page,
  }) => {
    await page.route("**/api/tasks", async (route) => {
      await route.abort("timedout");
    });
    await page.goto("/");
    await openOverview(page);
    await expect(page.getByTestId("tasks-error")).toBeVisible();
    await expect(page.getByTestId("tasks-error")).not.toContainText("signal timed out");
    await expect(page.getByTestId("tasks-error")).toContainText(/timed out|Could not load|Try again/i);
    await expect(page.getByTestId("tasks-error")).not.toContainText("Failed to fetch");
    await expect(page.getByTestId("tasks-retry")).toBeVisible();
  });

  test("decision banner ignores needs_you tasks without a pending confirmation", async ({
    page,
  }) => {
    await page.route("**/api/messages", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ messages: [] }),
      });
    });
    await page.route("**/api/projects", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          projects: [],
          needsYou: [
            {
              id: "stale-task",
              kind: "task",
              title: "Stuck from last year",
              subtitle: "Needs you",
              taskId: "stale-task",
            },
          ],
          stats: { activeProjects: 0, working: 0, needsYou: 1 },
        }),
      });
    });
    await page.goto("/");
    await openOverview(page);
    await expect(page.getByTestId("pending-decision-banner")).toHaveCount(0);
  });

  test("plan card and recent thread titles do not show raw markdown markers", async ({
    page,
  }) => {
    await page.route("**/api/messages", async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as {
        messages?: Array<Record<string, unknown>>;
      };
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      messages.push(
        {
          id: "md-user",
          seq: 9_001,
          role: "user",
          kind: "user",
          content: "Please run `pnpm test`",
          payload: null,
        },
        {
          id: "md-plan",
          seq: 9_002,
          role: "assistant",
          kind: "confirmation",
          content: "Done when README is updated.",
          payload: {
            projectPlanId: "plan-md",
            name: "**Plan card — README**",
            goal: "Document `pnpm dev`",
            completionCriterion: "README lists **install** steps.",
            milestones: [
              {
                title: "Write **docs**",
                tasks: [{ intention: "Add `README` notes", endState: "Notes exist." }],
              },
            ],
            status: "needs_you",
          },
        },
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ messages }),
      });
    });
    await page.goto("/");
    const card = page.getByTestId("project-plan-card");
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Plan card — README");
    await expect(card).not.toContainText("**Plan card");
    await expect(card).not.toContainText("`pnpm dev`");
    await expect(card).toContainText("1 milestone · 1 task");
    await expect(card).not.toContainText("Write **docs**");
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: "Please run" }),
    ).toBeVisible();
  });

  test("README project plan card uses outcome milestones and overview shows their status", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Message").fill(README_REQUEST);
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByTestId("project-plan-card");
    await expect(card).toHaveCount(1, { timeout: 45_000 });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Approve the project plan?");
    await expect(card).toContainText("Add a Local development section to README.md");
    await expect(card).toContainText("milestone");
    await expect(card).toContainText("task");
    await expect(card).not.toContainText("Ship the first slice");
    await expect(card).not.toContainText("Read README.md, AGENTS.md");
    const approve = card.getByTestId("project-plan-approve");
    if (await approve.isVisible()) {
      await approve.click();
    }

    await openOverview(page);
    if ((await page.getByTestId("queued-toggle").count()) > 0) {
      await page.getByTestId("queued-toggle").click();
    }
    await expect(page.getByTestId("task-project-name").first()).toBeVisible();
    await expect(page.getByTestId("project-group")).toHaveCount(0);
    const readmeTask = page.getByTestId("task-row").filter({
      hasText: "Add a Local development",
    });
    if ((await readmeTask.count()) === 0 && (await page.getByTestId("queued-toggle").count()) > 0) {
      await page.getByTestId("queued-toggle").click();
    }
    if ((await readmeTask.count()) === 0 && (await page.getByTestId("closed-toggle").count()) > 0) {
      await page.getByTestId("closed-toggle").click();
    }
    await expect(readmeTask).toBeVisible();
    await expect(readmeTask).toHaveAttribute(
      "data-section",
      /running|queued|needs_you|stalled|done/,
    );
  });

  test("home chat shows a PR chip when a task is ready", async ({ page }) => {
    const goal = `Write a PR that documents core flow ${Date.now()}`;
    await page.goto("/");
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, {
      headers: { "Cache-Control": "no-cache" },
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
      headers: { "Cache-Control": "no-cache", "content-type": "application/json" },
      data: { content: "hello leftover badge" },
    });
    expect(created.ok()).toBeTruthy();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: "hello leftover badge" }),
    ).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("chat-bubble-agent").last()).toBeVisible({
      timeout: 45_000,
    });

    await page.reload();
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    await expect(page.getByTestId("nav-chat")).toHaveAttribute("aria-label", "Chat");
  });
});
