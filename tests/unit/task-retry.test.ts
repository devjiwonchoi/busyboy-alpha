import { beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { applyConfirmation, retryApprovedTask } from "@/lib/agent/main";
import { executeApprovedTask } from "@/lib/agent/worker";
import { FORCE_WORKER_ERROR_INTENTION } from "@/lib/agent/mock-provider";
import { POST as retryRoute } from "@/app/api/tasks/[id]/retry/route";
import { authedRequest } from "../helpers";

describe("retry approved Needs You tasks", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("rejects retrying a plan that was never approved or run", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "draft a plan",
      endState: "It should draft a plan",
      steps: ["plan"],
      priority: 1,
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps },
    });

    await expect(retryApprovedTask("tester", task.id)).rejects.toThrow(
      /has not run yet/,
    );
    const response = await retryRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(response.status).toBe(409);
    expect((await db.getTask(task.id))?.status).toBe("needs_you");
  });

  it("accepts retry over HTTP and re-runs the worker after the response", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: FORCE_WORKER_ERROR_INTENTION,
      endState: "It should fail clearly",
      steps: ["explode"],
      priority: 1,
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps },
    });
    await expect(applyConfirmation("tester", task.id, "approve")).rejects.toThrow(
      /Forced worker failure/,
    );

    const response = await retryRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { task?: { status?: string } };
    expect(body.task?.status).toBe("in_progress");

    await vi.waitFor(async () => {
      const errors = (await db.listMessages()).filter(
        (row) => row.kind === "error" && row.taskId === task.id,
      );
      expect(errors.length).toBeGreaterThanOrEqual(2);
    });
    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();
    expect((await db.getTask(task.id))?.status).toBe("needs_you");
  });

  it("re-runs a previously approved task that landed in Failed", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: FORCE_WORKER_ERROR_INTENTION,
      endState: "It should fail clearly",
      steps: ["explode"],
      priority: 1,
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps },
    });
    await expect(applyConfirmation("tester", task.id, "approve")).rejects.toThrow(
      /Forced worker failure/,
    );
    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();
    expect((await db.getTask(task.id))?.status).toBe("needs_you");
    await db.updateTask(task.id, { status: "failed", recoveryActive: false });
    await expect(retryApprovedTask("tester", task.id)).rejects.toThrow(
      /Forced worker failure/,
    );
    await flushBackgroundWorkForTests();
    expect((await db.getTask(task.id))?.status).toBe("needs_you");
    const errors = (await db.listMessages()).filter((row) => row.kind === "error");
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it("retries a Needs You task that already has a worker result", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a launch checklist",
      endState: "It should write a launch checklist",
      steps: ["write"],
      priority: 1,
      status: "in_progress",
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
    await executeApprovedTask("tester", task.id);
    await db.updateTask(task.id, {
      status: "needs_you",
      result: "Changed files:\n- README.md\nPull request failed",
      currentStep: 1,
    });

    const retried = await retryApprovedTask("tester", task.id);
    expect(retried?.status).toBe("done");
    expect(retried?.result).toMatch(/requested work is finished/i);
  });

  it("clears the previous stall error when a failed task is retried", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a stalled draft __BUSYBOY_STALL_TASK__",
      endState: "It should write a stalled draft",
      steps: ["write"],
      priority: 1,
      status: "needs_you",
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
    await db.updateTask(task.id, {
      status: "failed",
      currentStep: 1,
      loopError: "This task stopped making progress.",
      result: "This task stopped making progress.",
    });

    const retried = await retryApprovedTask("tester", task.id);
    expect(retried?.status).toBe("done");
    expect(retried?.loopError).toBeNull();
  });
});
