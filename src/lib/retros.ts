import "server-only";

import { createScopedDb } from "./db/scoped";

export type TaskRetro = {
  id: string;
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
  createdAt: Date;
};

export type RetroExport = {
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
  createdAt: string;
};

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

export async function writeTaskRetro(input: {
  userId: string;
  taskId: string;
  outcome: "merged" | "closed";
}): Promise<{ wentWell: string; rememberNext: string }> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) throw new Error("Task not found");
  const events = await db.listTaskEvents(task.id);
  const history = [
    `Intention: ${task.intention}`,
    `End state: ${task.endState}`,
    `Steps: ${task.steps.join("; ")}`,
    `Result: ${task.result ?? "(none)"}`,
    `CI fixes: ${task.loopAttempt ?? 0}`,
    `Loop error: ${task.loopError ?? "(none)"}`,
    task.researchBrief
      ? `Research: ${task.researchBrief.summary}\nPractices: ${task.researchBrief.practices.join("; ")}`
      : "Research: (none)",
    `Events: ${events.map((event) => event.type).join(", ") || "(none)"}`,
    `Outcome: ${input.outcome}`,
  ].join("\n");

  const { agentProviderName } = await import("./env");
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    const practice = task.researchBrief?.practices[0];
    return {
      wentWell:
        task.result?.trim() ||
        (input.outcome === "merged"
          ? `${task.intention} merged.`
          : `${task.intention} closed without merging.`),
      rememberNext:
        practice ||
        task.loopError?.trim() ||
        (input.outcome === "merged"
          ? "Reuse the research brief and CI notes on the next similar task."
          : "Start a new task if this work is still needed."),
    };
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
            "wentWell: what went well.",
            "rememberNext: what to remember next time.",
            "Use only facts from the history. Do not invent causes.",
            history,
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
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
}): Promise<TaskRetro> {
  const db = createScopedDb(input.userId);
  const existing = await db.getRetroByTaskId(input.taskId);
  if (existing) return asTaskRetro(existing);
  return asTaskRetro(await db.insertRetro(input));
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
    outcome: row.outcome === "closed" ? "closed" : "merged",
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
