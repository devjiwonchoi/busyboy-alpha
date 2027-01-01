import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { authedRequest } from "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { POST as skipCard } from "@/app/api/action-cards/skip/route";
import { POST as undoSkip } from "@/app/api/action-cards/undo/route";
import { POST as cancelTaskRoute } from "@/app/api/tasks/[id]/cancel/route";
import { DELETE as deleteTaskRoute, GET as getTaskRoute } from "@/app/api/tasks/[id]/route";
import { GET as listTasksRoute } from "@/app/api/tasks/route";
import { cancelTask, deleteTask, skipActionCard, undoSkipActionCard } from "@/lib/task-lifecycle";
import { syncTaskProgress } from "@/lib/task-progress";
import { heuristicNeedsYouAction } from "@/lib/needs-you-action";
import { fallbackShortTitle } from "@/lib/short-title";

describe("task cancel, delete, skip, and card reconcile", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("cancels a running task and stops recovery", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Open https://example.com in a browser and capture the homepage",
      endState: "The homepage is captured",
      steps: ["open", "capture"],
      status: "in_progress",
    });
    await db.updateTask(task.id, {
      recoveryActive: true,
      recoveryAttempt: 2,
      workflowRunId: "wf_1",
    });

    const canceled = await cancelTask("tester", task.id);
    expect(canceled?.status).toBe("canceled");
    expect(canceled?.recoveryActive).toBe(false);
    expect(canceled?.workflowRunId).toBeNull();
    expect((await db.listActiveTasks()).some((row) => row.id === task.id)).toBe(false);
  });

  it("soft-deletes a task so it disappears from lists", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a packing list",
      endState: "The list is written",
      steps: ["draft"],
      status: "needs_you",
    });
    await deleteTask("tester", task.id);
    expect(await db.listTasks()).toHaveLength(0);
    expect((await db.getTask(task.id))?.deletedAt).toBeTruthy();

    const listed = await listTasksRoute(authedRequest("http://localhost/api/tasks"));
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as { tasks: Array<{ id: string }> };
    expect(body.tasks.some((row) => row.id === task.id)).toBe(false);

    const detail = await getTaskRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}`),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(detail.status).toBe(404);
  });

  it("skips an action card, cancels the task, and restores it on undo", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Draft a gated checklist",
      endState: "The checklist is drafted",
      steps: ["draft"],
      status: "needs_you",
    });
    const card = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { taskId: task.id, status: "needs_you" },
    });

    const skipped = await skipActionCard("tester", { messageId: card.id });
    expect(skipped.task?.status).toBe("canceled");
    expect((await db.getTask(task.id))?.status).toBe("canceled");

    await db.updateTask(task.id, { status: "needs_you" });
    const { syncTasksForList } = await import("@/lib/tasks-list-sync");
    const queued = await syncTasksForList("tester");
    expect(queued.needsYou.some((row) => row.taskId === task.id)).toBe(false);
    await db.updateTask(task.id, { status: "canceled" });

    const restored = await undoSkipActionCard("tester", skipped.undoId);
    expect(restored.task?.status).toBe("needs_you");
    const confirmation = await db.getLatestConfirmation(task.id);
    expect(confirmation?.payload?.decision).toBeUndefined();
    expect(confirmation?.payload?.skipped).toBeUndefined();
  });

  it("dedupes two identical GitHub cards for one task and keeps counts aligned", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Daily task summary",
      endState: "Today's tasks are summarized",
      steps: ["collect"],
      status: "needs_you",
      repoFullName: "acme/web-app",
    });
    const action = heuristicNeedsYouAction({
      error: "GitHub write access for acme/web-app is not available: missing token",
      repoFullName: "acme/web-app",
    });
    await db.updateTask(task.id, {
      needsYouAction: action,
      result: "GitHub write access for acme/web-app is not available: missing token",
      currentStep: 1,
    });
    for (let i = 0; i < 2; i += 1) {
      await db.insertMessage({
        role: "assistant",
        kind: "confirmation",
        content: `${action.reason} ${action.label}`,
        taskId: task.id,
        payload: {
          recoveryExhausted: true,
          needsYouAction: action,
          status: "needs_you",
        },
      });
    }

    const listed = await listTasksRoute(authedRequest("http://localhost/api/tasks"));
    const body = (await listed.json()) as {
      needsYou: Array<{ taskId: string | null }>;
      awaiting: number;
    };
    expect(body.needsYou.filter((row) => row.taskId === task.id)).toHaveLength(1);
    expect(body.awaiting).toBe(body.needsYou.length);

    const openCards = (await db.listMainMessages()).filter(
      (row) =>
        row.kind === "confirmation" &&
        row.taskId === task.id &&
        !row.payload?.decision &&
        row.payload?.superseded !== true,
    );
    expect(openCards).toHaveLength(1);
    expect(action.label).toBe("Connect GitHub");
    expect((await db.getTask(task.id))?.needsYouAction?.label).toBe("Connect GitHub");
  });

  it("clears cards whose task is already canceled", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Old blocked task",
      endState: "It should finish",
      steps: ["work"],
      status: "canceled",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "Reconnect GitHub",
      taskId: task.id,
      payload: { recoveryExhausted: true, status: "needs_you" },
    });
    const listed = await listTasksRoute(authedRequest("http://localhost/api/tasks"));
    const body = (await listed.json()) as { needsYou: unknown[]; awaiting: number };
    expect(body.needsYou).toHaveLength(0);
    expect(body.awaiting).toBe(0);
  });

  it("keeps unchecked end-state checks pending when the task failed", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Ship the readme",
      endState: "The README lists setup steps. The README lists run steps.",
      steps: ["write"],
      status: "needs_you",
    });
    await db.updateTask(task.id, {
      result: "Worker failed",
      currentStep: 1,
      loopError: "Worker failed",
    });
    const progress = await syncTaskProgress("tester", task.id);
    expect(progress?.checks.length).toBeGreaterThan(0);
    expect(progress?.checks.every((check) => check.status === "pending")).toBe(true);
  });

  it("gives every task a short title instead of the raw intention", async () => {
    const db = createScopedDb("tester");
    const intention =
      "Open https://example.com in a browser, capture the homepage, and save a screenshot";
    const task = await db.insertTask({
      intention,
      endState: "The homepage screenshot is saved",
      steps: ["open"],
      status: "todo",
    });
    expect(task.shortTitle).toBe(fallbackShortTitle({ intention }));
    expect(task.shortTitle?.split(" ").length).toBeLessThanOrEqual(6);
    expect(task.shortTitle).not.toBe(intention);

    const listed = await listTasksRoute(authedRequest("http://localhost/api/tasks"));
    const body = (await listed.json()) as {
      tasks: Array<{ id: string; shortTitle?: string; intention: string }>;
    };
    const row = body.tasks.find((item) => item.id === task.id);
    expect(row?.shortTitle).toBeTruthy();
    expect(row?.shortTitle).not.toBe(row?.intention);
  });

  it("exposes cancel, skip, undo, and delete over authenticated APIs", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a launch checklist",
      endState: "The checklist exists",
      steps: ["draft"],
      status: "needs_you",
    });
    const card = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { taskId: task.id },
    });

    const skipped = await skipCard(
      authedRequest("http://localhost/api/action-cards/skip", {
        method: "POST",
        body: JSON.stringify({ messageId: card.id }),
      }),
    );
    expect(skipped.status).toBe(200);
    const skipBody = (await skipped.json()) as { undoId: string };
    const undone = await undoSkip(
      authedRequest("http://localhost/api/action-cards/undo", {
        method: "POST",
        body: JSON.stringify({ undoId: skipBody.undoId }),
      }),
    );
    expect(undone.status).toBe(200);
    expect((await db.getTask(task.id))?.status).toBe("needs_you");

    const canceled = await cancelTaskRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}/cancel`, { method: "POST" }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(canceled.status).toBe(200);
    expect((await db.getTask(task.id))?.status).toBe("canceled");

    const deleted = await deleteTaskRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(deleted.status).toBe(200);
    expect(await db.listTasks()).toHaveLength(0);
  });
});
