import "server-only";

import { inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import { createScopedDb } from "./db/scoped";
import { tasks } from "./db/schema";
import { isOpenConfirmationDecision } from "./confirmation-card";
import { formatErrorForUser } from "./format-error";
import { emitTaskFailed } from "./notifications/emit";
import { composeChatTaskResult } from "./task-result";

export const TASK_STALL_MS = 20 * 60 * 1000;
export const TASK_STALL_ERROR =
  "This task stopped making progress.";
export const TASK_DEAD_RUN_ERROR =
  "The task run stopped unexpectedly.";

export function taskStallMs(): number {
  const raw = process.env.BUSYBOY_TASK_STALL_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return TASK_STALL_MS;
}

function timeMs(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

function lastProgressMs(task: {
  lastProgressAt?: Date | string | null;
  updatedAt?: Date | string | null;
}): number {
  const heartbeat = timeMs(task.lastProgressAt);
  if (heartbeat > 0) return heartbeat;
  return timeMs(task.updatedAt);
}

async function workflowRunState(
  runId: string | null | undefined,
): Promise<"alive" | "dead" | "unknown"> {
  const id = runId?.trim();
  if (!id) return "unknown";
  if (process.env.VITEST === "true" || process.env.BUSYBOY_AGENT_PROVIDER === "mock") {
    return "unknown";
  }
  try {
    const { getRun } = await import("workflow/api");
    const run = getRun(id);
    const status = await run.status;
    if (status === "pending" || status === "running") return "alive";
    if (status === "failed" || status === "cancelled" || status === "completed") {
      return "dead";
    }
    return "unknown";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/not found|unknown run|no such/i.test(message)) return "dead";
    return "unknown";
  }
}

function stallDetail(input: {
  reason: string;
  previous?: string | null;
}): string {
  const previous = input.previous?.trim();
  if (!previous) return input.reason;
  if (previous.includes(input.reason)) return previous;
  return `${input.reason}\n\n${previous}`;
}

async function markTaskFailed(input: {
  userId: string;
  taskId: string;
  reason: string;
  eventType: "stalled" | "failed";
}) {
  const db = createScopedDb(input.userId);
  const current = await db.getTask(input.taskId);
  if (!current || current.status !== "in_progress") return null;

  const formatted = formatErrorForUser(new Error(input.reason));
  const detail = stallDetail({
    reason: formatted.content || input.reason,
    previous: current.loopError || current.result,
  });
  const claimed = await db.claimTaskFailure(input.taskId, detail);
  if (!claimed) return null;

  await db.insertTaskEvent({
    taskId: input.taskId,
    type: input.eventType,
    payload: {
      error: detail,
      errorName: formatted.errorName,
      statusCode: formatted.statusCode ?? null,
    },
  });
  try {
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: composeChatTaskResult({
        outcome: "The task could not be finished.",
        prUrl: current.prUrl ?? null,
        prState: current.prUrl ? "open" : "none",
        ciState: "none",
        next: "Retry the task or edit the end state.",
        kind: "failed",
      }),
      taskId: input.taskId,
      payload: {
        errorName: formatted.errorName,
        statusCode: formatted.statusCode ?? null,
        message: detail,
        stalled: input.eventType === "stalled",
      },
    });
  } catch (error) {
    console.error("[busyboy] Failed to write stalled-task error reply", error);
  }
  await emitTaskFailed({
    userId: input.userId,
    taskId: input.taskId,
    refNumber: current.refNumber,
    detail: current.intention,
  });
  return claimed;
}

async function reconcileStaleNeedsYou(userId: string) {
  const db = createScopedDb(userId);
  const rows = await db.listTasks();
  const messages = await db.listMainMessages();
  for (const task of rows) {
    if (task.status !== "needs_you" || task.editRequested) continue;
    const open = messages.some((message) =>
      isOpenConfirmationDecision({
        kind: message.kind,
        payload: message.payload,
        taskId: message.taskId,
        task,
      }),
    );
    if (open) continue;

    const ran = Boolean(task.result?.trim()) || task.currentStep > 0;
    const confirmation = await db.getLatestConfirmation(task.id);
    const decision = (confirmation?.payload as { decision?: string } | null)?.decision;
    if (!ran && decision !== "approve") {
      if (!confirmation) {
        await db.insertMessage({
          role: "assistant",
          kind: "confirmation",
          content: task.endState,
          taskId: task.id,
          payload: {
            taskId: task.id,
            intention: task.intention,
            end_state: task.endState,
            steps: task.steps,
            priority: task.priority,
            refNumber: task.refNumber ?? null,
            status: "needs_you",
          },
        });
      }
      continue;
    }

    const detail =
      task.result?.trim() ||
      task.loopError?.trim() ||
      "This task is no longer waiting for a decision.";
    await db.updateTask(task.id, {
      status: "failed",
      result: detail,
      loopError: task.loopError || detail,
      recoveryActive: false,
    });
    await db.insertTaskEvent({
      taskId: task.id,
      type: "failed",
      payload: { error: detail, staleNeedsYou: true },
    });
    const { cancelNeedsYouReminders } = await import("./notifications/emit");
    await cancelNeedsYouReminders(userId, { taskId: task.id });
    const { scheduleTaskRecovery } = await import("./task-recovery");
    scheduleTaskRecovery(userId, task.id, detail);
  }
}

export async function reconcileUserTasks(userId: string, now = Date.now()) {
  const db = createScopedDb(userId);
  const timeout = taskStallMs();
  const active = await db.listActiveTasks();
  for (const task of active) {
    const runState = await workflowRunState(task.workflowRunId);
    const silentFor = now - lastProgressMs(task);
    if (task.recoveryActive && silentFor < timeout) continue;
    if (runState === "alive" && silentFor < timeout) continue;
    if (runState !== "dead" && silentFor < timeout) continue;
    const failed = await markTaskFailed({
      userId,
      taskId: task.id,
      reason: runState === "dead" ? TASK_DEAD_RUN_ERROR : TASK_STALL_ERROR,
      eventType: "stalled",
    });
    if (failed) {
      const { scheduleTaskRecovery } = await import("./task-recovery");
      scheduleTaskRecovery(
        userId,
        task.id,
        runState === "dead" ? TASK_DEAD_RUN_ERROR : TASK_STALL_ERROR,
      );
    }
  }
  const failedTasks = await db.listFailedTasks();
  for (const task of failedTasks) {
    if (task.recoveryActive) continue;
    const { scheduleTaskRecovery } = await import("./task-recovery");
    scheduleTaskRecovery(
      userId,
      task.id,
      task.loopError || task.result || "The task could not be finished.",
    );
  }
  await reconcileStaleNeedsYou(userId);
}

export async function reconcileAllWatchableTasks(now = Date.now()) {
  const db = await getDb();
  const rows = await db
    .select({ userId: tasks.userId })
    .from(tasks)
    .where(inArray(tasks.status, ["in_progress", "needs_you"]));
  const userIds = [...new Set(rows.map((row) => row.userId))];
  let stalled = 0;
  let cleared = 0;
  for (const userId of userIds) {
    const before = await createScopedDb(userId).listTasks();
    await reconcileUserTasks(userId, now);
    const { reconcileActionCards } = await import("./task-lifecycle");
    await reconcileActionCards(userId);
    const { resolveStalePendingReplies } = await import("./stale-replies");
    await resolveStalePendingReplies(userId);
    const after = await createScopedDb(userId).listTasks();
    for (const task of after) {
      const previous = before.find((row) => row.id === task.id);
      if (previous?.status === "in_progress" && task.status === "failed") stalled += 1;
      if (previous?.status === "needs_you" && task.status !== "needs_you") cleared += 1;
    }
  }
  const { recoverDroppedTaskRetros } = await import("./retros");
  await recoverDroppedTaskRetros();
  return { users: userIds.length, stalled, cleared };
}

export async function touchRunningTask(userId: string, taskId: string) {
  return createScopedDb(userId).touchTaskProgress(taskId);
}

export async function withTaskHeartbeat<T>(
  userId: string,
  taskId: string,
  work: () => Promise<T>,
): Promise<T> {
  await touchRunningTask(userId, taskId);
  const intervalMs = Math.min(30_000, Math.max(1_000, Math.floor(taskStallMs() / 3)));
  const timer = setInterval(() => {
    void touchRunningTask(userId, taskId).catch((error) => {
      console.error("[busyboy] Task heartbeat failed", error);
    });
  }, intervalMs);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
