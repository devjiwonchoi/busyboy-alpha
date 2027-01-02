import "server-only";

import { isOpenConfirmationDecision } from "@/lib/confirmation-card";
import { createScopedDb } from "@/lib/db/scoped";
import { alignGithubNeedsYouAction } from "@/lib/github-connection";
import type { NeedsYouAction } from "@/lib/db/schema";

export const CHAT_PAGE_SIZE = 50;

type ChatRow = {
  id: string;
  seq: number;
  kind: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cardKey(message: ChatRow): string | null {
  if (message.kind !== "confirmation") return null;
  const payload = asRecord(message.payload);
  if (message.taskId) return `task:${message.taskId}`;
  if (typeof payload.projectPlanId === "string") return `plan:${payload.projectPlanId}`;
  if (typeof payload.connectorActionId === "string") {
    return `connector:${payload.connectorActionId}`;
  }
  if (typeof payload.irreversibleAction === "string") {
    return `irreversible:${message.id}`;
  }
  return `message:${message.id}`;
}

export async function presentChatMessages<T extends ChatRow>(
  userId: string,
  rows: T[],
): Promise<T[]> {
  const db = createScopedDb(userId);
  const [tasks, plans, githubConnected] = await Promise.all([
    db.listTasksIncludingDeleted(),
    db.listProjectPlansForUser(),
    import("@/lib/github-connection").then((mod) => mod.userHasGithubConnection(userId)),
  ]);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const planById = new Map(plans.map((plan) => [plan.id, plan]));
  const latestOpenByKey = new Map<string, string>();

  const presented = rows.map((row) => {
    if (row.kind !== "confirmation") return row;
    const payload = asRecord(row.payload);
    const task = row.taskId ? taskById.get(row.taskId) : null;
    const planId =
      typeof payload.projectPlanId === "string" ? payload.projectPlanId : null;
    const plan = planId ? planById.get(planId) : null;
    const open = isOpenConfirmationDecision({
      kind: row.kind,
      payload,
      taskId: row.taskId,
      task: task
        ? {
            status: task.deletedAt ? "canceled" : task.status,
            editRequested: task.editRequested,
          }
        : row.taskId
          ? null
          : undefined,
      planStatus: plan?.status ?? null,
    });
    const staleTask =
      Boolean(row.taskId) &&
      (!task ||
        Boolean(task?.deletedAt) ||
        task?.status === "done" ||
        task?.status === "canceled");
    let nextPayload = payload;
    if (
      payload.needsYouAction &&
      typeof payload.needsYouAction === "object" &&
      (payload.needsYouAction as { kind?: string }).kind === "reconnect_github"
    ) {
      const aligned = alignGithubNeedsYouAction(
        payload.needsYouAction as NeedsYouAction,
        githubConnected,
      );
      if (
        aligned.label !== (payload.needsYouAction as NeedsYouAction).label ||
        aligned.reason !== (payload.needsYouAction as NeedsYouAction).reason
      ) {
        nextPayload = {
          ...payload,
          needsYouAction: aligned,
          title: `${aligned.label}?`,
          reason: aligned.reason,
        };
      }
    }
    if ((!open || staleTask) && !nextPayload.decision && nextPayload.superseded !== true) {
      nextPayload = { ...nextPayload, superseded: true };
    }
    const key = cardKey({ ...row, payload: nextPayload });
    if (open && !staleTask && key) {
      latestOpenByKey.set(key, row.id);
    }
    return nextPayload === payload ? row : { ...row, payload: nextPayload };
  });

  return presented.map((row) => {
    if (row.kind !== "confirmation") return row;
    const payload = asRecord(row.payload);
    const key = cardKey(row);
    if (!key) return row;
    const latest = latestOpenByKey.get(key);
    if (!latest || latest === row.id) return row;
    if (payload.decision || payload.superseded === true || payload.skipped === true) {
      return row;
    }
    return { ...row, payload: { ...payload, superseded: true } };
  });
}

export function mergeChatRows<T extends { id: string; seq: number }>(
  primary: T[],
  extra: T[],
): T[] {
  const seen = new Set(primary.map((row) => row.id));
  const merged = [...primary];
  for (const row of extra) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    merged.push(row);
  }
  return merged.sort((left, right) => left.seq - right.seq);
}
