import "server-only";

import { sql } from "drizzle-orm";
import { classifyTaskCostOutcome } from "./cost-measurement";
import { getDb } from "./db/client";
import { createScopedDb } from "./db/scoped";
import { redactSecrets } from "./format-error";

export const TASK_RETRO_OUTCOMES = [
  "merged",
  "completed",
  "closed",
  "canceled",
  "failed",
] as const;

export type TaskRetroOutcome = (typeof TASK_RETRO_OUTCOMES)[number];

export type TaskRetro = {
  id: string;
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: TaskRetroOutcome;
  wentWell: string;
  rememberNext: string;
  createdAt: Date;
};

export type RetroExport = {
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  outcome: TaskRetroOutcome;
  wentWell: string;
  rememberNext: string;
  createdAt: string;
};

export function isTaskRetroOutcome(value: string): value is TaskRetroOutcome {
  return (TASK_RETRO_OUTCOMES as readonly string[]).includes(value);
}

export function asTaskRetroOutcome(value: string): TaskRetroOutcome {
  return isTaskRetroOutcome(value) ? value : "merged";
}

export function retroOutcomeForTask(task: {
  status: string;
  prUrl?: string | null;
  prState?: string | null;
  deletedAt?: Date | string | null;
}): TaskRetroOutcome | null {
  const classified = classifyTaskCostOutcome(task);
  if (classified === "merged") return "merged";
  if (classified === "completed") return "completed";
  const prState = task.prState?.trim().toLowerCase() || "";
  if (task.status === "canceled" || classified === "cancelled") {
    return prState === "closed" ? "closed" : "canceled";
  }
  if (classified === "failed") return "failed";
  return null;
}

export function exportRetro(row: TaskRetro): RetroExport {
  return {
    taskId: row.taskId,
    projectId: row.projectId,
    prUrl: row.prUrl,
    outcome: row.outcome,
    wentWell: row.wentWell,
    rememberNext: row.rememberNext,
    createdAt: row.createdAt.toISOString(),
  };
}

function rowsFromExecute(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  return [];
}

async function queryRows(query: ReturnType<typeof sql>) {
  const db = await getDb();
  return rowsFromExecute(await db.execute(query));
}

function factText(value: unknown, fallback = "-"): string {
  if (value == null || value === "") return fallback;
  return redactSecrets(String(value));
}

async function loadRetroCostFacts(userId: string, taskId: string): Promise<string> {
  try {
    const [taskCost] = await queryRows(sql`
      SELECT outcome, cost_usd, input_tokens, output_tokens, total_tokens, calls, models, roles, retry_count
      FROM busyboy_task_cost
      WHERE user_id = ${userId} AND task_id = ${taskId}
    `);
    const sessions = await queryRows(sql`
      SELECT session_kind, session_key, role, cost_usd, duration_seconds, calls, models
      FROM busyboy_session_cost
      WHERE user_id = ${userId} AND task_id = ${taskId}
      ORDER BY session_kind, session_key
    `);
    const runs = await queryRows(sql`
      SELECT role, status, stop_reason, error, duration_seconds, model
      FROM busyboy_agent_runs
      WHERE user_id = ${userId} AND task_id = ${taskId}
      ORDER BY started_at
    `);
    const spend = taskCost
      ? [
          `Cost: $${Number(taskCost.cost_usd ?? 0).toFixed(4)}`,
          `Tokens: in ${taskCost.input_tokens ?? 0} / out ${taskCost.output_tokens ?? 0} / total ${taskCost.total_tokens ?? 0}`,
          `Calls: ${taskCost.calls ?? 0}`,
          `Models: ${factText(taskCost.models, "(none)")}`,
          `Roles: ${factText(taskCost.roles, "(none)")}`,
          `Retries: ${taskCost.retry_count ?? 0}`,
        ].join("\n")
      : "Cost: (unavailable)";
    const sessionLines =
      sessions.length > 0
        ? sessions
            .map(
              (row) =>
                `${factText(row.session_kind)}:${factText(row.session_key)} role=${factText(row.role)} cost=$${Number(row.cost_usd ?? 0).toFixed(4)} calls=${row.calls ?? 0} models=${factText(row.models)}`,
            )
            .join("\n")
        : "(none)";
    const runLines =
      runs.length > 0
        ? runs
            .map(
              (row) =>
                `${factText(row.role)} ${factText(row.status)} stop=${factText(row.stop_reason)} error=${factText(row.error)} model=${factText(row.model)}`,
            )
            .join("\n")
        : "(none)";
    return redactSecrets([spend, `Sessions:\n${sessionLines}`, `Work logs:\n${runLines}`].join("\n"));
  } catch (error) {
    console.error("[busyboy] Retro cost lookup failed", error);
    return "Cost: (unavailable)";
  }
}

function mockRetroCopy(input: {
  intention: string;
  result?: string | null;
  loopError?: string | null;
  researchPractice?: string | null;
  outcome: TaskRetroOutcome;
  costFacts: string;
}): { wentWell: string; rememberNext: string } {
  const succeeded = input.outcome === "merged" || input.outcome === "completed";
  const failure =
    input.loopError?.trim() ||
    input.result?.trim() ||
    (succeeded ? "" : `${input.intention} did not finish.`);
  return {
    wentWell: redactSecrets(
      input.result?.trim() ||
        (input.outcome === "merged"
          ? `${input.intention} merged.`
          : input.outcome === "completed"
            ? `${input.intention} finished.`
            : `${input.intention} ended as ${input.outcome}.`),
    ),
    rememberNext: redactSecrets(
      [
        succeeded
          ? input.researchPractice || "Reuse the research brief and CI notes on the next similar task."
          : failure || "Start a new task if this work is still needed.",
        "Do similar work cheaper by cutting retries and unused model calls.",
        input.costFacts.split("\n")[0] ?? "",
      ]
        .filter(Boolean)
        .join(" "),
    ),
  };
}

export async function writeTaskRetro(input: {
  userId: string;
  taskId: string;
  outcome: TaskRetroOutcome;
}): Promise<{ wentWell: string; rememberNext: string }> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) throw new Error("Task not found");
  const events = await db.listTaskEvents(task.id);
  const costFacts = await loadRetroCostFacts(input.userId, task.id);
  const history = [
    `Intention: ${task.intention}`,
    `End state: ${task.endState}`,
    `Steps: ${task.steps.join("; ")}`,
    `Result: ${task.result ?? "(none)"}`,
    `CI fixes: ${task.loopAttempt ?? 0}`,
    `Loop error: ${task.loopError ?? "(none)"}`,
    `Attempts: worker ${task.attempt ?? 0}, recovery ${task.recoveryAttempt ?? 0}`,
    task.researchBrief
      ? `Research: ${task.researchBrief.summary}\nPractices: ${task.researchBrief.practices.join("; ")}`
      : "Research: (none)",
    `Events: ${events.map((event) => event.type).join(", ") || "(none)"}`,
    `Outcome: ${input.outcome}`,
    input.outcome === "failed" || input.outcome === "closed" || input.outcome === "canceled"
      ? `Failure: ${task.loopError || task.result || "(none)"}`
      : "Failure: (none)",
    costFacts,
  ].join("\n");
  const safeHistory = redactSecrets(history);

  const { agentProviderName } = await import("./env");
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    return mockRetroCopy({
      intention: task.intention,
      result: task.result,
      loopError: task.loopError,
      researchPractice: task.researchBrief?.practices[0],
      outcome: input.outcome,
      costFacts,
    });
  }

  const { generateText, Output } = await import("ai");
  const { z } = await import("zod");
  const { getGatewayModel } = await import("./agent/gateway-provider");
  const { getActiveGatewayModelId, runWithUserModels } = await import("./agent/model-context");
  const { recordGenerateTextUsage } = await import("./usage");
  const { runWithUsageContext } = await import("./usage-context");
  const { assertSharedCreditForCurrentCall } = await import("./shared-credit");
  const result = await runWithUsageContext(
    { userId: input.userId, role: "main", taskId: task.id },
    () =>
      runWithUserModels(input.userId, "main", async () => {
        await assertSharedCreditForCurrentCall();
        return generateText({
          model: getGatewayModel(),
          output: Output.object({
            schema: z.object({
              wentWell: z.string().trim().min(1).max(600),
              rememberNext: z.string().trim().min(1).max(600),
            }),
          }),
          prompt: [
            "Write a short task retro from this history.",
            "Cover the outcome, what the task cost and where the spend went, why it failed if it did, and how to do similar work cheaper next time.",
            "wentWell: what went well, including useful spend.",
            "rememberNext: what to remember next time, including the cheaper path.",
            "Use only facts from the history. Do not invent causes.",
            safeHistory,
          ].join("\n"),
        });
      }),
  );
  await recordGenerateTextUsage(result, {
    role: "main",
    model: getActiveGatewayModelId(),
    taskId: task.id,
  });
  const { logGenerateTextResult } = await import("./work-log");
  await logGenerateTextResult(result, {
    model: getActiveGatewayModelId(),
    phase: "retro",
  });
  const parsed = result.output;
  if (!parsed?.wentWell?.trim() || !parsed.rememberNext?.trim()) {
    throw new Error("The retro model returned an empty retro.");
  }
  return {
    wentWell: parsed.wentWell.trim(),
    rememberNext: parsed.rememberNext.trim(),
  };
}

export async function recordTaskRetro(input: {
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: TaskRetroOutcome;
  wentWell: string;
  rememberNext: string;
}): Promise<TaskRetro> {
  const recorded = await recordTaskRetroCreated(input);
  return recorded.retro;
}

async function recordTaskRetroCreated(input: {
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: TaskRetroOutcome;
  wentWell: string;
  rememberNext: string;
}): Promise<{ retro: TaskRetro; created: boolean }> {
  const db = createScopedDb(input.userId);
  const existing = await db.getRetroByTaskId(input.taskId);
  if (existing) return { retro: asTaskRetro(existing), created: false };
  const inserted = await db.insertRetro(input);
  return { retro: asTaskRetro(inserted.row), created: inserted.created };
}

export async function ensureTaskRetro(input: {
  userId: string;
  taskId: string;
  outcome?: TaskRetroOutcome;
}): Promise<TaskRetro | null> {
  const db = createScopedDb(input.userId);
  const existing = await db.getRetroByTaskId(input.taskId);
  if (existing) return asTaskRetro(existing);
  const task = await db.getTask(input.taskId);
  if (!task) return null;
  const outcome = input.outcome ?? retroOutcomeForTask(task);
  if (!outcome) return null;
  if (!input.outcome && outcome === "failed") {
    const { taskRecoveryMaxAttempts } = await import("./task-recovery");
    if (task.recoveryActive || (task.recoveryAttempt ?? 0) < taskRecoveryMaxAttempts()) {
      return null;
    }
  }
  try {
    const copy = await writeTaskRetro({
      userId: input.userId,
      taskId: task.id,
      outcome,
    });
    const recorded = await recordTaskRetroCreated({
      userId: input.userId,
      taskId: task.id,
      projectId: task.projectId,
      prUrl: task.prUrl,
      prNumber: task.prNumber,
      repoFullName: task.repoFullName,
      outcome,
      wentWell: copy.wentWell,
      rememberNext: copy.rememberNext,
    });
    if (!recorded.created) return recorded.retro;
    const retro = recorded.retro;
    await db.insertMemory({
      scope: task.projectId ? "project" : "global",
      projectId: task.projectId,
      content: `Retro (${outcome}): ${copy.wentWell} Remember: ${copy.rememberNext}`,
    });
    if (task.projectId) {
      const { ingestTaskRetro } = await import("./agent/project-agent");
      await ingestTaskRetro(input.userId, task.id, {
        summary: copy.wentWell,
        learnings: [copy.rememberNext],
        outcome,
        prUrl: task.prUrl,
        merged: outcome === "merged",
      });
    }
    await db.updateTask(task.id, { loopPhase: "retro" });
    return retro;
  } catch (error) {
    console.error("[busyboy] Task retro failed", error);
    return (await db.getRetroByTaskId(task.id).then((row) => (row ? asTaskRetro(row) : null)));
  }
}

function asTaskRetro(row: {
  id: string;
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: string;
  wentWell: string;
  rememberNext: string;
  createdAt: Date;
}): TaskRetro {
  return {
    ...row,
    outcome: asTaskRetroOutcome(row.outcome),
  };
}

export async function listExportedRetros(userId: string): Promise<RetroExport[]> {
  const db = createScopedDb(userId);
  const rows = await db.listRetros();
  return rows.map((row) => exportRetro(asTaskRetro(row)));
}

export async function listProjectRetros(
  userId: string,
  projectId: string,
): Promise<RetroExport[]> {
  const db = createScopedDb(userId);
  const rows = await db.listRetros(projectId);
  return rows.map((row) => exportRetro(asTaskRetro(row)));
}
