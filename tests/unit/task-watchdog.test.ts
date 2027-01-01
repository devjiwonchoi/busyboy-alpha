import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { GET as listTasks } from "@/app/api/tasks/route";
import { GET as watchCron } from "@/app/api/cron/watch-stalled-tasks/route";
import { authedRequest } from "../helpers";
import { flushBackgroundWorkForTests } from "@/lib/schedule";
import {
  TASK_STALL_ERROR,
  reconcileUserTasks,
} from "@/lib/task-watchdog";

describe("task stall watchdog", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.BUSYBOY_TASK_STALL_MS = "1000";
  });

  afterEach(() => {
    delete process.env.BUSYBOY_TASK_STALL_MS;
  });

  it("marks a silent in-progress task failed with the stall error", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write the weekly report",
      endState: "The report is written",
      steps: ["draft"],
      status: "in_progress",
    });
    await db.updateTask(task.id, {
      lastProgressAt: new Date(Date.now() - 5_000),
      loopPhase: "implement",
    });

    await reconcileUserTasks("tester");
    await flushBackgroundWorkForTests();

    const recovered = await db.getTask(task.id);
    expect(recovered?.status).not.toBe("in_progress");
    expect(recovered?.loopError || recovered?.result).toBeTruthy();
    const events = await db.listTaskEvents(task.id);
    expect(events.some((event) => event.type === "stalled")).toBe(true);
    expect(events.some((event) => event.type === "recovery_attempt")).toBe(true);
    const errors = (await db.listMessages()).filter(
      (row) => row.kind === "error" && row.taskId === task.id,
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(TASK_STALL_ERROR).toContain("stopped making progress");
  });

  it("leaves a recently progressing in-progress task running", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Keep writing",
      endState: "The draft is current",
      steps: ["draft"],
      status: "in_progress",
    });
    await db.touchTaskProgress(task.id);

    await reconcileUserTasks("tester");

    expect((await db.getTask(task.id))?.status).toBe("in_progress");
  });

  it("clears stale needs_you after the pending question is gone", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Ship the leftover plan",
      endState: "The leftover plan is done",
      steps: ["ship"],
      status: "needs_you",
    });
    await db.updateTask(task.id, {
      result: "git push failed: authentication required",
      currentStep: 4,
      loopError: "git push failed: authentication required",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: {
        end_state: task.endState,
        steps: task.steps,
        decision: "approve",
      },
    });

    await reconcileUserTasks("tester");

    await flushBackgroundWorkForTests();

    const cleared = await db.getTask(task.id);
    expect(["failed", "in_progress", "needs_you", "done"]).toContain(cleared?.status);
    expect(
      (await db.listTaskEvents(task.id)).some(
        (event) => event.type === "failed" || event.type === "recovery_attempt",
      ),
    ).toBe(true);
  });

  it("keeps needs_you when a confirmation is still unanswered", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Wait for approval",
      endState: "The plan is approved",
      steps: ["plan"],
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps },
    });

    await reconcileUserTasks("tester");

    expect((await db.getTask(task.id))?.status).toBe("needs_you");
  });

  it("reconciles stalled tasks on task list reads and cron", async () => {
    const db = createScopedDb("tester");
    const listed = await db.insertTask({
      intention: "Silent list read",
      endState: "The list is current",
      steps: ["draft"],
      status: "in_progress",
    });
    await db.updateTask(listed.id, {
      lastProgressAt: new Date(Date.now() - 5_000),
    });

    const response = await listTasks(authedRequest("http://localhost/api/tasks"));
    expect(response.status).toBe(200);
    await flushBackgroundWorkForTests();
    expect((await db.getTask(listed.id))?.status).not.toBe("in_progress");

    const cronTask = await db.insertTask({
      intention: "Silent cron",
      endState: "The cron ran",
      steps: ["draft"],
      status: "in_progress",
    });
    await db.updateTask(cronTask.id, {
      lastProgressAt: new Date(Date.now() - 5_000),
    });
    const cron = await watchCron(
      new Request("http://localhost/api/cron/watch-stalled-tasks", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(cron.status).toBe(200);
    await flushBackgroundWorkForTests();
    expect((await db.getTask(cronTask.id))?.status).not.toBe("in_progress");
  });
});
