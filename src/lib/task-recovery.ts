import "server-only";

import { createScopedDb } from "./db/scoped";
import type { NeedsYouAction } from "./db/schema";
import {
  heuristicNeedsYouAction,
  parseNeedsYouAction,
} from "./needs-you-action";
import { emitTaskNeedsYou } from "./notifications/emit";
import { scheduleBackground } from "./schedule";

export const RECOVERY_STRATEGIES = [
  "retry",
  "resume_checkpoint",
  "fresh_sandbox",
  "switch_runner",
  "switch_model",
  "replan_step",
] as const;

export type RecoveryStrategy = (typeof RECOVERY_STRATEGIES)[number];

export const TASK_RECOVERY_MAX_ATTEMPTS = 4;
export const TASK_RECOVERY_BUDGET_MS = 30 * 60 * 1000;

export function taskRecoveryMaxAttempts(): number {
  const raw = process.env.BUSYBOY_RECOVERY_MAX_ATTEMPTS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  return TASK_RECOVERY_MAX_ATTEMPTS;
}

export function taskRecoveryBudgetMs(): number {
  const raw = process.env.BUSYBOY_RECOVERY_BUDGET_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return TASK_RECOVERY_BUDGET_MS;
}

export function taskRecoveryBackoffMs(attempt: number): number {
  const raw = process.env.BUSYBOY_RECOVERY_BACKOFF_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  const base =
    Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : process.env.VITEST === "true"
        ? 0
        : 2_000;
  return base * Math.max(1, attempt);
}

export function strategyForAttempt(attempt: number): RecoveryStrategy {
  const index = Math.max(0, attempt - 1) % RECOVERY_STRATEGIES.length;
  return RECOVERY_STRATEGIES[index] ?? "retry";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function budgetExceeded(startedAt: Date | string | null | undefined, now = Date.now()) {
  if (!startedAt) return false;
  const started = startedAt instanceof Date ? startedAt.getTime() : Date.parse(startedAt);
  if (!Number.isFinite(started)) return false;
  return now - started >= taskRecoveryBudgetMs();
}

async function chooseNeedsYouAction(input: {
  userId: string;
  error: string;
  intention: string;
}): Promise<NeedsYouAction> {
  const fallback = heuristicNeedsYouAction({
    error: input.error,
    intention: input.intention,
  });
  if (process.env.VITEST === "true" || process.env.BUSYBOY_AGENT_PROVIDER === "mock") {
    return fallback;
  }
  try {
    const { generateText } = await import("ai");
    const { gateway } = await import("@ai-sdk/gateway");
    const { getActiveGatewayModelId } = await import("./agent/model-context");
    const result = await generateText({
      model: gateway(getActiveGatewayModelId()),
      prompt: [
        "Pick ONE concrete next action a person must take after automatic recovery failed.",
        "Do not choose a generic Retry unless a human-triggered retry is specifically likely to help, and say why.",
        "Return JSON only: {\"label\":\"...\",\"kind\":\"reconnect_github|add_env_var|switch_runner|approve_scope|custom\",\"payload\":{},\"reason\":\"one plain sentence\"}",
        `Task: ${input.intention}`,
        `Failure: ${input.error}`,
      ].join("\n"),
    });
    const parsed = parseNeedsYouAction(JSON.parse(result.text));
    if (!parsed) return fallback;
    if (
      parsed.kind === "custom" &&
      parsed.payload.retry === true &&
      !/temporar|outage|later retry|human/i.test(parsed.reason)
    ) {
      return fallback;
    }
    return { ...parsed, attempts: fallback.attempts };
  } catch (error) {
    console.error("[busyboy] Needs-you action model pick failed", error);
    return fallback;
  }
}

export async function exhaustTaskRecovery(input: {
  userId: string;
  taskId: string;
  error: string;
}) {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) return null;
  if (task.status === "needs_you" && task.needsYouAction) return task;
  if (task.status !== "in_progress" && task.status !== "failed") return task;

  const attempts = (await db.listTaskEvents(task.id))
    .filter((event) => event.type === "recovery_attempt")
    .map((event) => {
      const payload = (event.payload ?? {}) as {
        strategy?: string;
        outcome?: string;
        attempt?: number;
      };
      return {
        what: payload.strategy
          ? `Attempt ${payload.attempt ?? "?"}: ${payload.strategy}`
          : "Recovery attempt",
        outcome: payload.outcome ?? "unknown",
        at:
          event.createdAt instanceof Date
            ? event.createdAt.toISOString()
            : String(event.createdAt ?? new Date().toISOString()),
      };
    });
  const chosen = await chooseNeedsYouAction({
    userId: input.userId,
    error: input.error || task.loopError || task.result || "The task could not be finished.",
    intention: task.intention,
  });
  const action = { ...chosen, attempts };
  await db.updateTask(task.id, {
    status: "needs_you",
    recoveryActive: false,
    needsYouAction: action,
    loopError: task.loopError || input.error,
    result: task.result || input.error,
  });
  const message = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: `${action.reason} ${action.label}`,
    taskId: task.id,
    payload: {
      taskId: task.id,
      intention: task.intention,
      end_state: task.endState,
      originalEndState: task.endState,
      steps: task.steps,
      priority: task.priority,
      refNumber: task.refNumber ?? null,
      status: "needs_you",
      recoveryExhausted: true,
      needsYouAction: action,
      error: input.error,
    },
  });
  await db.insertTaskEvent({
    taskId: task.id,
    type: "recovery_exhausted",
    payload: {
      error: input.error,
      attempts: task.recoveryAttempt,
      action,
    },
  });
  await emitTaskNeedsYou({
    userId: input.userId,
    taskId: task.id,
    refNumber: task.refNumber,
    messageId: message.id,
    detail: action.reason,
  });
  return db.getTask(task.id);
}

async function applyStrategy(
  userId: string,
  taskId: string,
  strategy: RecoveryStrategy,
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) return;
  if (strategy === "resume_checkpoint") {
    await db.updateTask(taskId, {
      recoveryStrategy: strategy,
      recoveryFreshSandbox: false,
    });
    return;
  }
  if (strategy === "fresh_sandbox") {
    await db.updateTask(taskId, {
      recoveryStrategy: strategy,
      recoveryFreshSandbox: true,
    });
    return;
  }
  if (strategy === "switch_runner") {
    const next = task.preferredRunner === "cloud" ? "local" : "cloud";
    await db.updateTask(taskId, {
      recoveryStrategy: strategy,
      preferredRunner: next,
    });
    return;
  }
  if (strategy === "switch_model") {
    const { getUserModelSettings } = await import("./model-settings");
    const settings = await getUserModelSettings(userId);
    const current = task.recoveryWorkerModel || settings.effectiveWorkerModel;
    const alternate = current.includes("codex")
      ? settings.effectiveMainModel
      : "openai/gpt-5.4-codex";
    await db.updateTask(taskId, {
      recoveryStrategy: strategy,
      recoveryWorkerModel: alternate === current ? settings.effectiveMainModel : alternate,
    });
    return;
  }
  if (strategy === "replan_step") {
    const index = Math.min(task.currentStep, Math.max(0, task.steps.length - 1));
    const steps = [...task.steps];
    const current = steps[index] ?? "Finish the remaining work";
    if (!current.includes("(replanned)")) {
      steps[index] = `${current} (replanned)`;
    }
    await db.updateTask(taskId, {
      recoveryStrategy: strategy,
      steps,
    });
    return;
  }
  await db.updateTask(taskId, {
    recoveryStrategy: strategy,
    recoveryFreshSandbox: false,
  });
}

export async function runTaskRecovery(userId: string, taskId: string, reason: string) {
  const db = createScopedDb(userId);
  const current = await db.getTask(taskId);
  if (!current) return;
  if (current.status !== "in_progress" && current.status !== "failed") return;

  const maxAttempts = taskRecoveryMaxAttempts();
  if (
    current.recoveryAttempt >= maxAttempts ||
    budgetExceeded(current.recoveryStartedAt)
  ) {
    await exhaustTaskRecovery({ userId, taskId, error: reason });
    return;
  }

  const claimed = await db.claimTaskRecovery(taskId, maxAttempts);
  if (!claimed) {
    const latest = await db.getTask(taskId);
    if (
      latest &&
      (latest.status === "failed" || latest.status === "in_progress") &&
      (latest.recoveryAttempt >= maxAttempts || budgetExceeded(latest.recoveryStartedAt))
    ) {
      await exhaustTaskRecovery({
        userId,
        taskId,
        error: reason,
      });
    }
    return;
  }

  const strategy = strategyForAttempt(claimed.recoveryAttempt);
  await applyStrategy(userId, taskId, strategy);
  await db.insertTaskEvent({
    taskId,
    type: "recovery_attempt",
    payload: {
      attempt: claimed.recoveryAttempt,
      strategy,
      reason,
      outcome: "started",
    },
  });

  const backoff = taskRecoveryBackoffMs(claimed.recoveryAttempt);
  if (backoff > 0) await sleep(backoff);

  try {
    const { startApprovedTask } = await import("./agent/start-task");
    await startApprovedTask(userId, taskId);
    const after = await db.getTask(taskId);
    await db.insertTaskEvent({
      taskId,
      type: "recovery_attempt",
      payload: {
        attempt: claimed.recoveryAttempt,
        strategy,
        reason,
        outcome: after?.status === "in_progress" ? "running" : after?.status ?? "unknown",
      },
    });
    if (after && after.status !== "in_progress") {
      await db.updateTask(taskId, { recoveryActive: false });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.insertTaskEvent({
      taskId,
      type: "recovery_attempt",
      payload: {
        attempt: claimed.recoveryAttempt,
        strategy,
        reason,
        outcome: "failed",
        error: message,
      },
    });
    await db.updateTask(taskId, { recoveryActive: false });
    scheduleTaskRecovery(userId, taskId, message);
  }
}

export function scheduleTaskRecovery(userId: string, taskId: string, reason: string) {
  scheduleBackground(async () => {
    try {
      await runTaskRecovery(userId, taskId, reason);
    } catch (error) {
      console.error("[busyboy] Task recovery failed", error);
    }
  });
}

async function resolveOwnedTask(userId: string, id: string) {
  const db = createScopedDb(userId);
  const byId = await db.getTask(id);
  if (byId) return byId;
  if (/^\d+$/.test(id.trim())) {
    return db.getTaskByRef(Number(id.trim()));
  }
  return null;
}

export async function claimNeedsYouAction(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await resolveOwnedTask(userId, taskId);
  if (!task) {
    throw new Error("Task not found");
  }
  if (task.status !== "needs_you" || task.editRequested) {
    throw new Error(`Cannot execute a needs-you action in status ${task.status}`);
  }
  const action = parseNeedsYouAction(task.needsYouAction);
  if (!action) {
    throw new Error("Task is not waiting on a needs-you action");
  }

  if (action.kind === "approve_scope") {
    const patch: {
      intention?: string;
      endState?: string;
      steps?: string[];
    } = {};
    if (typeof action.payload.intention === "string" && action.payload.intention.trim()) {
      patch.intention = action.payload.intention.trim();
    }
    if (typeof action.payload.endState === "string" && action.payload.endState.trim()) {
      patch.endState = action.payload.endState.trim();
    }
    if (Array.isArray(action.payload.steps)) {
      const steps = action.payload.steps.filter(
        (step): step is string => typeof step === "string" && step.trim().length > 0,
      );
      if (steps.length > 0) patch.steps = steps;
    }
    if (Object.keys(patch).length > 0) {
      await db.updateTask(task.id, patch);
    }
  }

  const { claimApprovedTaskRetry } = await import("./agent/main");
  await claimApprovedTaskRetry(userId, task.id);

  const afterClaim: {
    preferredRunner?: string;
    recoveryWorkerModel?: string;
  } = {};
  if (action.kind === "switch_runner") {
    afterClaim.preferredRunner =
      typeof action.payload.runner === "string" && action.payload.runner.trim()
        ? action.payload.runner.trim()
        : "cloud";
  }
  if (action.kind === "custom") {
    if (typeof action.payload.runner === "string" && action.payload.runner.trim()) {
      afterClaim.preferredRunner = action.payload.runner.trim();
    }
    if (typeof action.payload.model === "string" && action.payload.model.trim()) {
      afterClaim.recoveryWorkerModel = action.payload.model.trim();
    }
  }
  if (Object.keys(afterClaim).length > 0) {
    await db.updateTask(task.id, afterClaim);
  }

  await db.insertTaskEvent({
    taskId: task.id,
    type: "needs_you_action",
    payload: { kind: action.kind, label: action.label },
  });
  return db.getTask(task.id);
}

export async function executeNeedsYouAction(userId: string, taskId: string) {
  const claimed = await claimNeedsYouAction(userId, taskId);
  if (!claimed) {
    throw new Error("Task not found");
  }
  const { startApprovedTask } = await import("./agent/start-task");
  await startApprovedTask(userId, claimed.id);
  return createScopedDb(userId).getTask(claimed.id);
}
