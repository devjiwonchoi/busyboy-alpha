import { expect, test, type Page } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";

const headers = {
  "x-test-user-id": "tester",
  "Cache-Control": "no-cache",
};

async function startApprovedProject(page: Page, name: string) {
  await page.goto("/");
  await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
  await page.getByLabel("Message").fill(`Start a project: ${name}`);
  await page.getByRole("button", { name: "Send" }).click();

  const planCard = page.getByTestId("project-plan-card").filter({ hasText: name });
  await expect(planCard).toHaveCount(1, { timeout: 45_000 });
  const approvePlan = planCard.getByTestId("project-plan-approve");
  if (await approvePlan.isVisible()) {
    await approvePlan.click();
  }
  await expect(planCard.getByTestId("project-plan-decided")).toContainText("Approved", {
    timeout: 45_000,
  });

  let projectId = "";
  await expect
    .poll(
      async () => {
        const projects = await page.request.get(`/api/projects?ts=${Date.now()}`, { headers });
        if (!projects.ok()) return "";
        const projectPayload = (await projects.json()) as {
          projects: Array<{ id: string; name: string }>;
        };
        projectId = projectPayload.projects.find((row) => row.name === name)?.id ?? "";
        return projectId;
      },
      { timeout: 45_000 },
    )
    .not.toBe("");

  await expect
    .poll(
      async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const payload = (await listed.json()) as {
          tasks: Array<{ id: string; status: string; projectId?: string | null }>;
        };
        const settled = payload.tasks.find(
          (row) => row.projectId === projectId && row.status !== "in_progress",
        );
        return settled?.id ?? "";
      },
      { timeout: 45_000 },
    )
    .not.toBe("");

  return { id: projectId, name };
}

test.describe("legacy plan approval stall", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("revises and approves a needs_you task on a legacy NULL-hash plan", async ({
    page,
  }) => {
    const project = await startApprovedProject(page, `LegacyPlan${Date.now()}`);
    const fixture = await page.request.post("/api/tasks/test-legacy-fixture", {
      headers: { ...headers, "content-type": "application/json" },
      data: { projectId: project.id },
    });
    expect(fixture.ok()).toBeTruthy();
    const seeded = (await fixture.json()) as { taskId: string; intention: string };

    await page.reload();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    const confirmation = page
      .locator(`[data-testid="confirmation-card"][data-task-id="${seeded.taskId}"]`)
      .last();
    await expect(confirmation.getByTestId("confirm-approve")).toBeVisible({ timeout: 20_000 });

    const before = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
      headers,
    });
    const beforeBody = (await before.json()) as {
      task: { endState: string };
      events: Array<{ type: string }>;
    };
    const startedBefore = beforeBody.events.filter((event) => event.type === "started").length;

    const revise = `Make ${seeded.intention} include a rollback note`;
    await page.getByLabel("Message").fill(revise);
    await page.getByRole("button", { name: "Send" }).click();
    await expect
      .poll(
        async () => {
          const detail = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
            headers,
          });
          if (!detail.ok()) return "";
          const payload = (await detail.json()) as { task: { endState: string; status: string } };
          return /rollback note/i.test(payload.task.endState) ? payload.task.endState : "";
        },
        { timeout: 45_000 },
      )
      .not.toBe("");

    await expect(confirmation.getByTestId("confirm-approve")).toBeVisible({ timeout: 20_000 });
    await confirmation.getByTestId("confirm-approve").click();

    await expect
      .poll(
        async () => {
          const listed = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
            headers,
          });
          if (!listed.ok()) return "";
          const payload = (await listed.json()) as { task: { status: string } };
          return payload.task.status;
        },
        { timeout: 45_000 },
      )
      .toMatch(/^(ready_for_review|done)$/);

    const detail = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
      headers,
    });
    expect(detail.ok()).toBeTruthy();
    const body = (await detail.json()) as {
      task: { status: string };
      events: Array<{ type: string }>;
    };
    expect(body.task.status).toMatch(/^(ready_for_review|done)$/);
    expect(body.events.filter((event) => event.type === "started").length).toBeGreaterThan(
      startedBefore,
    );
  });

  test("shows a visible error when execution fails before the worker starts", async ({
    page,
  }) => {
    const project = await startApprovedProject(page, `SilentStall${Date.now()}`);
    const fixture = await page.request.post("/api/tasks/test-legacy-fixture", {
      headers: { ...headers, "content-type": "application/json" },
      data: { projectId: project.id, breakPlan: true },
    });
    expect(fixture.ok()).toBeTruthy();
    const seeded = (await fixture.json()) as { taskId: string };

    await page.reload();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    const confirmation = page
      .locator(`[data-testid="confirmation-card"][data-task-id="${seeded.taskId}"]`)
      .last();
    await expect(confirmation.getByTestId("confirm-approve")).toBeVisible({ timeout: 20_000 });
    await confirmation.getByTestId("confirm-approve").click();

    await expect
      .poll(
        async () => {
          const listed = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
            headers,
          });
          if (!listed.ok()) return "";
          const payload = (await listed.json()) as {
            task: { status: string; result?: string | null };
          };
          return payload.task.status === "needs_you" && payload.task.result
            ? payload.task.status
            : "";
        },
        { timeout: 45_000 },
      )
      .toBe("needs_you");

    const detail = await page.request.get(`/api/tasks/${seeded.taskId}?ts=${Date.now()}`, {
      headers,
    });
    const body = (await detail.json()) as {
      task: { status: string; result?: string | null };
      events: Array<{ type: string }>;
    };
    expect(body.task.status).toBe("needs_you");
    expect(body.task.result).toMatch(/changed after approval/i);
    expect(body.events.filter((event) => event.type === "failed")).toHaveLength(1);
    const messages = await page.request.get(`/api/messages?ts=${Date.now()}`, { headers });
    const messagePayload = (await messages.json()) as {
      messages: Array<{ kind: string; taskId?: string | null }>;
    };
    expect(
      messagePayload.messages.filter(
        (row) => row.kind === "error" && row.taskId === seeded.taskId,
      ),
    ).toHaveLength(1);
    await page.reload();
    const errorBubble = page
      .locator(`[data-task-id="${seeded.taskId}"]`)
      .getByTestId("chat-bubble-error");
    await expect(errorBubble).toHaveCount(1);
    await expect(errorBubble).toContainText(/could not be finished/i);
  });
});
