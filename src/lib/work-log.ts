import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { agentRunEvents, agentRuns } from "./db/schema";
import { redactSecrets } from "./format-error";
import { newId } from "./ids";
import { getUsageContext, noteUnattributedRun } from "./usage-context";

const MAX_TEXT = 8_000;
const MAX_JSON = 16_000;

export type AgentRunContext = {
  runId: string;
  userId: string;
};

const runStore = new AsyncLocalStorage<AgentRunContext>();

export function getAgentRunContext(): AgentRunContext | undefined {
  return runStore.getStore();
}

function clip(value: string, max = MAX_TEXT): string {
  const redacted = redactSecrets(value);
  return redacted.length > max ? `${redacted.slice(0, max)}…` : redacted;
}

function redactValue(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (typeof value === "string") return clip(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 5) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      next[key] = redactValue(entry, depth + 1);
    }
    return next;
  }
  return clip(String(value));
}

function asPayload(value: unknown): Record<string, unknown> | null {
  const redacted = redactValue(value);
  if (!redacted || typeof redacted !== "object" || Array.isArray(redacted)) {
    return redacted == null ? null : { value: redacted };
  }
  const encoded = JSON.stringify(redacted);
  if (encoded.length <= MAX_JSON) return redacted as Record<string, unknown>;
  return { truncated: true, preview: encoded.slice(0, MAX_JSON) };
}

async function safeLog(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error("[busyboy] Work log write failed", error);
  }
}

export async function startAgentRun(input: {
  userId: string;
  taskId?: string | null;
  role: string;
  attempt?: number;
  model?: string | null;
  context?: Record<string, unknown> | null;
}): Promise<string | null> {
  const userId = input.userId.trim();
  if (!userId) return null;
  const id = newId();
  const taskId = input.taskId?.trim() || getUsageContext()?.taskId?.trim() || null;
  try {
    const db = await getDb();
    await db.insert(agentRuns).values({
      id,
      userId,
      taskId,
      role: input.role.trim() || "main",
      attempt: input.attempt ?? 0,
      model: input.model?.trim() || null,
      status: "running",
      context: asPayload(input.context ?? null),
      startedAt: new Date(),
    });
    if (!taskId) noteUnattributedRun(id);
    return id;
  } catch (error) {
    console.error("[busyboy] Work log start failed", error);
    return null;
  }
}

export async function appendAgentRunEvent(input: {
  kind: string;
  payload?: unknown;
}): Promise<void> {
  const current = runStore.getStore();
  if (!current) return;
  await safeLog(async () => {
    const db = await getDb();
    const seqRows = await db
      .select({
        next: sql<number>`coalesce(max(${agentRunEvents.seq}), 0) + 1`,
      })
      .from(agentRunEvents)
      .where(eq(agentRunEvents.runId, current.runId));
    await db.insert(agentRunEvents).values({
      id: newId(),
      runId: current.runId,
      userId: current.userId,
      seq: Number(seqRows[0]?.next ?? 1),
      kind: input.kind,
      payload: asPayload(input.payload ?? null),
      createdAt: new Date(),
    });
  });
}

export async function finishAgentRun(input: {
  runId: string | null;
  status: "completed" | "failed" | "timeout" | "aborted";
  stopReason?: string | null;
  error?: unknown;
}): Promise<void> {
  const runId = input.runId;
  if (!runId) return;
  await safeLog(async () => {
    const db = await getDb();
    const message =
      input.error instanceof Error
        ? input.error.message
        : input.error
          ? String(input.error)
          : null;
    await db
      .update(agentRuns)
      .set({
        status: input.status,
        stopReason: input.stopReason ? clip(input.stopReason, 500) : null,
        error: message ? clip(message, 2_000) : null,
        finishedAt: new Date(),
      })
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.status, "running")));
  });
}

function readSteps(result: unknown): unknown[] {
  if (!result || typeof result !== "object") return [];
  const steps = (result as { steps?: unknown }).steps;
  return Array.isArray(steps) ? steps : [];
}

export async function logGenerateTextResult(
  result: unknown,
  meta: { model?: string | null; phase?: string | null } = {},
): Promise<void> {
  if (!runStore.getStore()) return;
  const record = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  await appendAgentRunEvent({
    kind: "model_call",
    payload: {
      phase: meta.phase ?? null,
      model: meta.model ?? null,
      finishReason: record.finishReason ?? null,
      text: typeof record.text === "string" ? record.text : null,
      usage: record.usage ?? record.totalUsage ?? null,
    },
  });
  for (const step of readSteps(result)) {
    if (!step || typeof step !== "object") continue;
    const row = step as Record<string, unknown>;
    const toolCalls = Array.isArray(row.toolCalls) ? row.toolCalls : [];
    const toolResults = Array.isArray(row.toolResults) ? row.toolResults : [];
    if (toolCalls.length === 0 && toolResults.length === 0) continue;
    await appendAgentRunEvent({
      kind: "tool_calls",
      payload: {
        finishReason: row.finishReason ?? null,
        toolCalls,
        toolResults,
      },
    });
  }
}

export async function withAgentRun<T>(
  input: {
    userId: string;
    taskId?: string | null;
    role: string;
    attempt?: number;
    model?: string | null;
    context?: Record<string, unknown> | null;
  },
  work: () => Promise<T>,
): Promise<T> {
  const runId = await startAgentRun(input);
  if (!runId) return work();
  return runStore.run({ runId, userId: input.userId }, async () => {
    try {
      const result = await work();
      await finishAgentRun({ runId, status: "completed", stopReason: "completed" });
      return result;
    } catch (error) {
      const timeout =
        error instanceof Error &&
        (/timeout|deadline|aborted/i.test(error.name) ||
          /timeout|timed out|deadline|aborted/i.test(error.message));
      await appendAgentRunEvent({
        kind: "error",
        payload: {
          name: error instanceof Error ? error.name : "Error",
          message: error instanceof Error ? error.message : String(error),
        },
      });
      await finishAgentRun({
        runId,
        status: timeout ? "timeout" : "failed",
        stopReason: timeout ? "timeout" : "error",
        error,
      });
      throw error;
    }
  });
}
