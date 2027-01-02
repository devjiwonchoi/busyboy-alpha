import "server-only";

import { createScopedDb } from "@/lib/db/scoped";
import type { NeedsYouAction } from "@/lib/db/schema";
import { isClosedStatus, normalizeStatus } from "@/lib/task-model";

export const SKIP_UNDO_MS = 5_000;

export class TaskLifecycleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "TaskLifecycleError";
    this.status = status;
  }
}

type SkipUndoSnapshot = {
  at: string;
  kind: "task" | "decision" | "plan" | "connector" | "irreversible";
  taskId: string | null;
  previousStatus: string | null;
  previousEditRequested: boolean | null;
  previousNeedsYouAction: NeedsYouAction | null;
  previousRecoveryActive: boolean | null;
  previousDecision: unknown;
  previousPlanStatus: string | null;
  previousConnectorStatus: string | null;
  messageIds: string[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function resolveTask(userId: string, id: string) {
  const db = createScopedDb(userId);
  const byId = await db.getTask(id);
  if (byId) return byId;
  if (/^\d+$/.test(id.trim())) {
    return db.getTaskByRef(Number(id.trim()));
  }
  return null;
}

export async function stopTaskWork(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  await db.clearTaskLease(taskId);
  await db.updateTask(taskId, {
    recoveryActive: false,
    recoveryFreshSandbox: false,
    workflowRunId: null,
    needsYouAction: null,
  });
}

async function closeTaskCards(
  userId: string,
  taskId: string,
  patch: Record<string, unknown>,
) {
  const db = createScopedDb(userId);
  const messages = await db.listMainMessages();
  const closed: string[] = [];
  for (const message of messages) {
    if (message.kind !== "confirmation" || message.taskId !== taskId) continue;
    const payload = asRecord(message.payload);
    if (payload.decision || payload.superseded === true || payload.skipped === true) {
      continue;
    }
    await db.updateMessagePayload(message.id, { ...payload, ...patch });
    closed.push(message.id);
  }
  return closed;
}

export async function cancelTask(userId: string, taskIdOrRef: string) {
  const db = createScopedDb(userId);
  const task = await resolveTask(userId, taskIdOrRef);
  if (!task || task.deletedAt) {
    throw new TaskLifecycleError("Not found", 404);
  }
  if (normalizeStatus(task.status) === "canceled") {
    await stopTaskWork(userId, task.id);
    await closeTaskCards(userId, task.id, {
      decision: "hold",
      skipped: true,
      superseded: true,
    });
    const { ensureTaskRetro } = await import("./retros");
    await ensureTaskRetro({ userId, taskId: task.id });
    return db.getTask(task.id);
  }
  await stopTaskWork(userId, task.id);
  const updated = await db.updateTask(task.id, {
    status: "canceled",
    editRequested: false,
    recoveryActive: false,
    needsYouAction: null,
    workflowRunId: null,
  });
  await closeTaskCards(userId, task.id, {
    decision: "hold",
    skipped: true,
    superseded: true,
  });
  const { cancelNeedsYouReminders } = await import("@/lib/notifications/emit");
  await cancelNeedsYouReminders(userId, { taskId: task.id });
  await db.insertTaskEvent({
    taskId: task.id,
    type: "canceled",
    payload: { previousStatus: task.status },
  });
  const { ensureTaskRetro } = await import("./retros");
  await ensureTaskRetro({ userId, taskId: task.id });
  return updated;
}

export async function deleteTask(userId: string, taskIdOrRef: string) {
  const db = createScopedDb(userId);
  const task = await resolveTask(userId, taskIdOrRef);
  if (!task) {
    throw new TaskLifecycleError("Not found", 404);
  }
  if (task.deletedAt) {
    return task;
  }
  if (!isClosedStatus(normalizeStatus(task.status))) {
    await cancelTask(userId, task.id);
  } else {
    await stopTaskWork(userId, task.id);
    await closeTaskCards(userId, task.id, {
      decision: "hold",
      skipped: true,
      superseded: true,
    });
    const { ensureTaskRetro } = await import("./retros");
    await ensureTaskRetro({ userId, taskId: task.id });
  }
  const deleted = await db.updateTask(task.id, { deletedAt: new Date() });
  await db.insertTaskEvent({
    taskId: task.id,
    type: "deleted",
    payload: {},
  });
  return deleted;
}

async function persistSkipUndo(
  userId: string,
  snapshot: SkipUndoSnapshot,
  hostMessageId: string | null,
) {
  const db = createScopedDb(userId);
  if (hostMessageId) {
    const message = await db.getMessage(hostMessageId);
    if (message) {
      await db.updateMessagePayload(hostMessageId, {
        ...asRecord(message.payload),
        skipUndo: snapshot,
      });
      return hostMessageId;
    }
  }
  const stored = await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: "Skipped.",
    taskId: snapshot.taskId,
    payload: { skipUndo: snapshot, hiddenSkipUndo: true },
  });
  return stored.id;
}

export async function skipActionCard(
  userId: string,
  input: { messageId?: string | null; taskId?: string | null },
) {
  const db = createScopedDb(userId);
  const message = input.messageId ? await db.getMessage(input.messageId) : null;
  const taskId = input.taskId?.trim() || message?.taskId || null;
  const task = taskId ? await resolveTask(userId, taskId) : null;
  if (taskId && (!task || task.deletedAt)) {
    throw new TaskLifecycleError("Not found", 404);
  }

  const payload = asRecord(message?.payload);
  const snapshot: SkipUndoSnapshot = {
    at: new Date().toISOString(),
    kind: "decision",
    taskId: task?.id ?? null,
    previousStatus: task?.status ?? null,
    previousEditRequested: task?.editRequested ?? null,
    previousNeedsYouAction: (task?.needsYouAction as NeedsYouAction | null) ?? null,
    previousRecoveryActive: task?.recoveryActive ?? null,
    previousDecision: payload.decision ?? null,
    previousPlanStatus: null,
    previousConnectorStatus: null,
    messageIds: message ? [message.id] : [],
  };

  if (task) {
    snapshot.kind = "task";
    const closed = await closeTaskCards(userId, task.id, {
      decision: "hold",
      skipped: true,
    });
    snapshot.messageIds = [...new Set([...snapshot.messageIds, ...closed])];
    await cancelTask(userId, task.id);
  } else if (typeof payload.projectPlanId === "string") {
    snapshot.kind = "plan";
    const { applyProjectPlanConfirmation } = await import("@/lib/projects");
    const plan = await db.getProjectPlan(payload.projectPlanId);
    snapshot.previousPlanStatus = plan?.status ?? null;
    await applyProjectPlanConfirmation(userId, payload.projectPlanId, "hold");
  } else if (typeof payload.connectorActionId === "string") {
    snapshot.kind = "connector";
    const { applyConnectorActionDecision } = await import("@/lib/connectors/actions");
    const action = await db.getConnectorAction(payload.connectorActionId);
    snapshot.previousConnectorStatus = action?.status ?? null;
    await applyConnectorActionDecision({
      userId,
      actionId: payload.connectorActionId,
      decision: "hold",
    });
  } else if (typeof payload.irreversibleAction === "string" && message) {
    snapshot.kind = "irreversible";
    const { applyIrreversibleDecision } = await import("@/lib/agent/irreversible");
    await applyIrreversibleDecision({
      userId,
      messageId: message.id,
      decision: "hold",
    });
  } else if (message) {
    await db.updateMessagePayload(message.id, {
      ...payload,
      decision: "hold",
      skipped: true,
    });
  } else {
    throw new TaskLifecycleError("Action card not found", 404);
  }

  const undoId = await persistSkipUndo(userId, snapshot, message?.id ?? snapshot.messageIds[0] ?? null);
  return {
    undoId,
    expiresAt: new Date(Date.parse(snapshot.at) + SKIP_UNDO_MS).toISOString(),
    task: task ? await db.getTask(task.id) : null,
  };
}

export async function undoSkipActionCard(userId: string, undoId: string) {
  const db = createScopedDb(userId);
  const host = await db.getMessage(undoId);
  const snapshot = asRecord(host?.payload).skipUndo as SkipUndoSnapshot | undefined;
  if (!host || !snapshot?.at) {
    throw new TaskLifecycleError("Nothing to undo", 404);
  }
  if (Date.now() - Date.parse(snapshot.at) > SKIP_UNDO_MS) {
    throw new TaskLifecycleError("Undo expired", 409);
  }

  if (snapshot.kind === "task" && snapshot.taskId) {
    const task = await db.getTask(snapshot.taskId);
    if (!task || task.deletedAt) {
      throw new TaskLifecycleError("Not found", 404);
    }
    await db.updateTask(snapshot.taskId, {
      status: snapshot.previousStatus ?? "needs_you",
      editRequested: snapshot.previousEditRequested ?? false,
      needsYouAction: snapshot.previousNeedsYouAction,
      recoveryActive: snapshot.previousRecoveryActive ?? false,
    });
    for (const messageId of snapshot.messageIds) {
      const message = await db.getMessage(messageId);
      if (!message) continue;
      const payload = { ...asRecord(message.payload) };
      delete payload.decision;
      delete payload.skipped;
      delete payload.superseded;
      delete payload.skipUndo;
      await db.updateMessagePayload(messageId, payload);
    }
    await db.insertTaskEvent({
      taskId: snapshot.taskId,
      type: "skip_undone",
      payload: { previousStatus: snapshot.previousStatus },
    });
    return { task: await db.getTask(snapshot.taskId) };
  }

  if (snapshot.kind === "plan" && typeof asRecord(host.payload).projectPlanId === "string") {
    const planId = String(asRecord(host.payload).projectPlanId);
    await db.updateProjectPlan(planId, {
      status: snapshot.previousPlanStatus ?? "needs_you",
    });
    await db.setProjectPlanDecision(planId, null);
  } else if (
    snapshot.kind === "connector" &&
    typeof asRecord(host.payload).connectorActionId === "string"
  ) {
    const actionId = String(asRecord(host.payload).connectorActionId);
    await db.updateConnectorAction(actionId, {
      status: snapshot.previousConnectorStatus ?? "needs_you",
    });
  }

  const payload = { ...asRecord(host.payload) };
  delete payload.decision;
  delete payload.skipped;
  delete payload.status;
  delete payload.skipUndo;
  await db.updateMessagePayload(host.id, payload);
  return { task: null };
}

export async function reconcileActionCards(userId: string) {
  const db = createScopedDb(userId);
  const [tasks, messages, githubConnected, plans] = await Promise.all([
    db.listTasksIncludingDeleted(),
    db.listMainMessages(),
    import("@/lib/github-connection").then((mod) => mod.userHasGithubConnection(userId)),
    db.listProjectPlansForUser(),
  ]);
  const { alignGithubNeedsYouAction } = await import("@/lib/github-connection");
  const { isOpenConfirmationDecision } = await import("@/lib/confirmation-card");
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const planById = new Map(plans.map((plan) => [plan.id, plan]));

  for (const task of tasks) {
    if (!task.needsYouAction || task.needsYouAction.kind !== "reconnect_github") continue;
    const aligned = alignGithubNeedsYouAction(task.needsYouAction, githubConnected);
    if (
      aligned.label !== task.needsYouAction.label ||
      aligned.reason !== task.needsYouAction.reason
    ) {
      await db.updateTask(task.id, { needsYouAction: aligned });
    }
  }

  const latestOpenByKey = new Map<string, string>();
  for (const message of messages) {
    if (message.kind !== "confirmation") continue;
    const payload = asRecord(message.payload);
    const task = message.taskId ? taskById.get(message.taskId) : null;
    const planId =
      typeof payload.projectPlanId === "string" ? payload.projectPlanId : null;
    const plan = planId ? (planById.get(planId) ?? null) : null;
    const open = isOpenConfirmationDecision({
      kind: message.kind,
      payload,
      taskId: message.taskId,
      task: task
        ? { status: task.deletedAt ? "canceled" : task.status, editRequested: task.editRequested }
        : message.taskId
          ? null
          : undefined,
      planStatus: plan?.status ?? null,
    });
    const staleTask =
      Boolean(message.taskId) &&
      (!task ||
        Boolean(task.deletedAt) ||
        task.status === "done" ||
        task.status === "canceled");
    if (!open || staleTask) {
      if (
        open ||
        staleTask ||
        payload.superseded === true
      ) {
        if (!payload.decision && payload.superseded !== true && (staleTask || !open)) {
          await db.updateMessagePayload(message.id, {
            ...payload,
            superseded: true,
          });
        }
      }
      continue;
    }
    const key = message.taskId
      ? `task:${message.taskId}`
      : planId
        ? `plan:${planId}`
        : typeof payload.connectorActionId === "string"
          ? `connector:${payload.connectorActionId}`
          : typeof payload.irreversibleAction === "string"
            ? `irreversible:${message.id}`
            : `message:${message.id}`;
    const previous = latestOpenByKey.get(key);
    if (previous) {
      const older = messages.find((row) => row.id === previous);
      if (older) {
        await db.updateMessagePayload(previous, {
          ...asRecord(older.payload),
          superseded: true,
        });
      }
    }
    latestOpenByKey.set(key, message.id);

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
        await db.updateMessagePayload(message.id, {
          ...payload,
          needsYouAction: aligned,
          title: `${aligned.label}?`,
          reason: aligned.reason,
        });
      }
    }
  }
}
