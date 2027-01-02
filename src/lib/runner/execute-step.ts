import "server-only";

import { createScopedDb } from "../db/scoped";
import type { RunnerCapabilities, RunnerKind } from "../db/schema";
import {
  acquireTaskLease,
  expireTaskLease,
  releaseTaskLease,
  renewTaskLease,
} from "./lease";
import { chooseRunner, formatLimitWaitStatus } from "./route";
import {
  cloudRunnerId,
  RUNNER_WAIT_POLL_MS,
  RUNNER_WAIT_POLL_TEST_MS,
  TASK_LEASE_RENEW_MS,
  TASK_LEASE_TTL_MS,
  type RunnerRecord,
  type TaskRunner,
  type TaskStepInput,
  type TaskStepResult,
} from "./types";

export type CreateTaskRunner = (record: RunnerRecord) => TaskRunner;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitPollMs() {
  return process.env.VITEST === "true" ? RUNNER_WAIT_POLL_TEST_MS : RUNNER_WAIT_POLL_MS;
}

function asRunnerRecord(row: {
  id: string;
  userId: string;
  kind: string;
  name: string;
  lastHeartbeatAt: Date | null;
  capabilities: RunnerCapabilities | null;
}): RunnerRecord {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind === "local" ? "local" : "cloud",
    name: row.name,
    lastHeartbeatAt: row.lastHeartbeatAt,
    capabilities: row.capabilities ?? {},
  };
}

export async function ensureCloudRunner(userId: string): Promise<RunnerRecord> {
  const db = createScopedDb(userId);
  const row = await db.upsertRunner({
    id: cloudRunnerId(userId),
    kind: "cloud",
    name: "Vercel Sandbox",
    lastHeartbeatAt: new Date(),
    capabilities: {},
  });
  return asRunnerRecord(row);
}

async function persistCheckpoint(
  userId: string,
  taskId: string,
  result: TaskStepResult,
) {
  if (!result.branch && !result.commit) return;
  const db = createScopedDb(userId);
  await db.updateTask(taskId, {
    ...(result.branch ? { headBranch: result.branch } : {}),
    ...(result.commit ? { headCommit: result.commit } : {}),
  });
}

export class TaskStoppedError extends Error {
  constructor(taskId: string, phase: "waiting" | "leasing") {
    super(
      phase === "waiting"
        ? `Task ${taskId} stopped while waiting for a runner.`
        : `Task ${taskId} stopped before a runner lease was acquired.`,
    );
    this.name = "TaskStoppedError";
  }
}

export function isTaskStoppedError(error: unknown): boolean {
  return error instanceof TaskStoppedError ||
    (error instanceof Error && error.name === "TaskStoppedError");
}

async function waitForRunnableRoute(input: {
  userId: string;
  taskId: string;
  now?: () => Date;
}): Promise<RunnerRecord> {
  const db = createScopedDb(input.userId);
  for (;;) {
    const task = await db.getTask(input.taskId);
    if (!task || task.status !== "in_progress") {
      throw new TaskStoppedError(input.taskId, "waiting");
    }
    await ensureCloudRunner(input.userId);
    const runners = (await db.listRunners()).map(asRunnerRecord);
    const decision = chooseRunner(
      runners,
      input.now?.() ?? new Date(),
      task.preferredRunner,
    );
    if (decision.action === "run") {
      if (task.loopError?.startsWith("Waiting for the local runner subscription limit")) {
        await db.updateTask(input.taskId, { loopError: null });
      }
      return decision.runner.id
        ? decision.runner
        : await ensureCloudRunner(input.userId);
    }
    const status = formatLimitWaitStatus(decision.resetAt);
    await db.updateTask(input.taskId, {
      status: "in_progress",
      loopError: status,
      result: status,
    });
    await db.insertTaskEvent({
      taskId: input.taskId,
      type: "runner_wait",
      payload: {
        runnerId: decision.runner.id,
        resetAt: decision.resetAt?.toISOString() ?? null,
        status,
      },
    });
    await sleep(waitPollMs());
  }
}

async function acquireWhenFree(input: {
  userId: string;
  taskId: string;
  runnerId: string;
}) {
  const db = createScopedDb(input.userId);
  for (;;) {
    const task = await db.getTask(input.taskId);
    if (!task || task.status !== "in_progress") {
      throw new TaskStoppedError(input.taskId, "leasing");
    }
    await expireTaskLease({ userId: input.userId, taskId: input.taskId });
    const leased = await acquireTaskLease({
      userId: input.userId,
      taskId: input.taskId,
      runnerId: input.runnerId,
    });
    if (leased) return leased;
    await sleep(waitPollMs());
  }
}

export async function runLeasedTaskStep(input: {
  userId: string;
  taskId: string;
  createRunner: CreateTaskRunner;
  step: Omit<TaskStepInput, "userId" | "taskId" | "checkpoint"> & {
    checkpoint?: TaskStepInput["checkpoint"];
  };
  ttlMs?: number;
  renewMs?: number;
}): Promise<TaskStepResult> {
  const db = createScopedDb(input.userId);
  const routed = await waitForRunnableRoute({
    userId: input.userId,
    taskId: input.taskId,
  });
  if (routed.kind === "local") {
    throw new Error(
      "A live local runner was selected, but this process has no local runner transport.",
    );
  }
  await db.heartbeatRunner(routed.id);
  const leased = await acquireWhenFree({
    userId: input.userId,
    taskId: input.taskId,
    runnerId: routed.id,
  });
  const attempt = leased.attempt;
  const ttlMs = input.ttlMs ?? TASK_LEASE_TTL_MS;
  const renewMs = input.renewMs ?? TASK_LEASE_RENEW_MS;
  const renewTimer = setInterval(() => {
    void renewTaskLease({
      userId: input.userId,
      taskId: input.taskId,
      runnerId: routed.id,
      attempt,
      ttlMs,
    });
  }, renewMs);
  try {
    const current = await db.getTask(input.taskId);
    const runner = input.createRunner(routed);
    const result = await runner.runStep({
      ...input.step,
      userId: input.userId,
      taskId: input.taskId,
      checkpoint: input.step.checkpoint ?? {
        branch: current?.headBranch ?? null,
        commit: current?.headCommit ?? null,
      },
      onEvent: async (event) => {
        await db.insertTaskEvent({
          taskId: input.taskId,
          type: event.type,
          payload: event.payload ?? null,
        });
        await input.step.onEvent?.(event);
      },
    });
    const stillHeld = await db.getTask(input.taskId);
    if (
      stillHeld?.leasedBy !== routed.id ||
      stillHeld.attempt !== attempt
    ) {
      throw new Error("Task step lost its runner lease before the result was stored.");
    }
    await persistCheckpoint(input.userId, input.taskId, result);
    return result;
  } finally {
    clearInterval(renewTimer);
    await releaseTaskLease({
      userId: input.userId,
      taskId: input.taskId,
      runnerId: routed.id,
      attempt,
    });
  }
}

export async function withTaskLease<T>(input: {
  userId: string;
  taskId: string;
  run: () => Promise<T>;
}): Promise<T> {
  const routed = await waitForRunnableRoute({
    userId: input.userId,
    taskId: input.taskId,
  });
  if (routed.kind !== "cloud") {
    throw new Error(
      "A live local runner was selected, but this process has no local runner transport.",
    );
  }
  const leased = await acquireWhenFree({
    userId: input.userId,
    taskId: input.taskId,
    runnerId: routed.id,
  });
  const attempt = leased.attempt;
  const renewTimer = setInterval(() => {
    void renewTaskLease({
      userId: input.userId,
      taskId: input.taskId,
      runnerId: routed.id,
      attempt,
    });
  }, TASK_LEASE_RENEW_MS);
  try {
    return await input.run();
  } finally {
    clearInterval(renewTimer);
    await releaseTaskLease({
      userId: input.userId,
      taskId: input.taskId,
      runnerId: routed.id,
      attempt,
    });
  }
}

export type { RunnerKind };
