import "server-only";

import { createScopedDb } from "./db/scoped";
import { scheduleBackground } from "./schedule";
import {
  isTaskPriority,
  isTaskStatus,
  normalizePriority,
  normalizeStatus,
  sortTasks,
  type TaskPriority,
  type TaskStatus,
} from "./task-model";

export class TaskUpdateError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "TaskUpdateError";
    this.status = status;
  }
}

async function childHasGenuineApproval(
  userId: string,
  child: {
    id: string;
    intention: string;
    endState: string;
    steps: string[];
    repoFullName: string | null;
    approvedHash: string | null;
  },
) {
  const { taskFieldsMatchApproval } = await import("./agent/task-approval");
  if (!taskFieldsMatchApproval(child)) return false;
  const confirmation = await createScopedDb(userId).getLatestConfirmation(child.id);
  if (!confirmation) return true;
  const decision = (confirmation.payload as { decision?: string } | null)?.decision;
  return decision === "approve";
}

async function leaveChildNeedsYou(
  userId: string,
  child: {
    id: string;
    intention: string;
    endState: string;
    steps: string[];
    priority: string;
    refNumber: number | null;
  },
  parentTaskId: string,
) {
  const db = createScopedDb(userId);
  await db.updateTask(child.id, { status: "needs_you", editRequested: false });
  const confirmation = await db.getLatestConfirmation(child.id);
  const decision = (confirmation?.payload as { decision?: string } | null)?.decision;
  if (!confirmation || decision) {
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: child.endState,
      taskId: child.id,
      payload: {
        taskId: child.id,
        intention: child.intention,
        end_state: child.endState,
        steps: child.steps,
        priority: child.priority,
        refNumber: child.refNumber ?? null,
        status: "needs_you",
      },
    });
  }
  await db.insertTaskEvent({
    taskId: child.id,
    type: "unblocked",
    payload: { parentTaskId, status: "needs_you" },
  });
  const { emitTaskNeedsYou } = await import("./notifications/emit");
  await emitTaskNeedsYou({
    userId,
    taskId: child.id,
    refNumber: child.refNumber,
    detail: child.intention,
  });
}

export async function promoteDependentTodos(userId: string, parentTaskId: string) {
  const db = createScopedDb(userId);
  const parent = await db.getTask(parentTaskId);
  if (!parent || parent.status !== "done") return [];

  const children = sortTasks(
    (await db.listChildTasks(parentTaskId)).filter((task) => task.status === "todo"),
  );
  const promoted: string[] = [];
  for (const child of children) {
    if (!(await childHasGenuineApproval(userId, child))) {
      await leaveChildNeedsYou(userId, child, parentTaskId);
      continue;
    }
    const updated = await db.updateTask(child.id, {
      status: "in_progress",
      editRequested: false,
    });
    if (!updated) continue;
    await db.insertTaskEvent({
      taskId: child.id,
      type: "unblocked",
      payload: { parentTaskId, status: "in_progress" },
    });
    promoted.push(child.id);
  }
  return promoted;
}

async function startPromotedTask(userId: string, taskId: string) {
  const { startApprovedTask } = await import("./agent/start-task");
  try {
    await startApprovedTask(userId, taskId);
  } catch (error) {
    const current = await createScopedDb(userId).getTask(taskId);
    if (
      error instanceof Error &&
      error.name === "UnapprovedTaskError" &&
      current &&
      current.status !== "in_progress"
    ) {
      return;
    }
    throw error;
  }
}

export async function startPromotedTasks(userId: string, taskIds: string[]) {
  if (taskIds.length === 0) return;
  const run = () =>
    Promise.all(taskIds.map((taskId) => startPromotedTask(userId, taskId)));
  if (process.env.VITEST === "true") {
    await run();
    return;
  }
  scheduleBackground(async () => {
    await run();
  });
}

export async function completeTaskAndFanOut(
  userId: string,
  taskId: string,
  result?: string | null,
  options?: { allowUnmergedPr?: boolean; skipRetro?: boolean },
) {
  const db = createScopedDb(userId);
  const current = await db.getTask(taskId);
  if (!current) {
    throw new TaskUpdateError("Task not found", 404);
  }
  if (current.prUrl && !options?.allowUnmergedPr) {
    const ci = current.ciState ?? "unknown";
    if (ci === "failing" || ci === "pending" || ci === "unknown") {
      throw new TaskUpdateError(
        current.loopError?.trim() ||
          "This task cannot be marked Done while CI is failing or still pending.",
        409,
      );
    }
    if (current.status !== "done") {
      throw new TaskUpdateError(
        "This task stays open until the pull request is merged.",
        409,
      );
    }
  }
  const updated = await db.updateTask(taskId, {
    status: "done",
    editRequested: false,
    ...(result !== undefined ? { result } : {}),
  });
  if (!updated) {
    throw new TaskUpdateError("Task not found", 404);
  }
  const promoted = await promoteDependentTodos(userId, taskId);
  await startPromotedTasks(userId, promoted);
  if (!options?.skipRetro) {
    const { scheduleTaskRetro } = await import("./retros");
    scheduleTaskRetro({ userId, taskId });
  }
  const finished = await db.getTask(taskId);
  if (finished?.projectId) {
    const { ingestTaskRetro } = await import("./agent/project-agent");
    await ingestTaskRetro(userId, taskId, {
      summary: finished.result?.trim() || `${finished.intention} finished.`,
      learnings: finished.result ? [finished.result] : [],
      outcome: finished.status,
    });
  }
  return { task: await db.getTask(taskId), promoted };
}

export async function updateTaskFields(
  userId: string,
  taskId: string,
  patch: {
    status?: TaskStatus;
    priority?: TaskPriority;
    parentTaskId?: string | null;
  },
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new TaskUpdateError("Not found", 404);
  }

  if (patch.parentTaskId) {
    if (patch.parentTaskId === taskId) {
      throw new TaskUpdateError("A task cannot depend on itself");
    }
    const parent = await db.getTask(patch.parentTaskId);
    if (!parent) {
      throw new TaskUpdateError("Parent task not found", 404);
    }
  }

  const nextStatus = patch.status ? normalizeStatus(patch.status) : task.status;
  const nextPriority = patch.priority
    ? normalizePriority(patch.priority)
    : task.priority;

  if (patch.status && !isTaskStatus(patch.status)) {
    throw new TaskUpdateError("Invalid status");
  }
  if (patch.priority && !isTaskPriority(patch.priority)) {
    throw new TaskUpdateError("Invalid priority");
  }

  if (nextStatus === "canceled" && task.status !== "canceled") {
    const { cancelTask } = await import("./task-lifecycle");
    return cancelTask(userId, taskId);
  }

  if (nextStatus === "done" && task.status !== "done") {
    if (patch.priority || patch.parentTaskId !== undefined) {
      await db.updateTask(taskId, {
        ...(patch.priority ? { priority: nextPriority } : {}),
        ...(patch.parentTaskId !== undefined ? { parentTaskId: patch.parentTaskId } : {}),
      });
    }
    const completed = await completeTaskAndFanOut(userId, taskId, task.result);
    return completed.task;
  }

  const parentTaskId =
    patch.parentTaskId !== undefined ? patch.parentTaskId : task.parentTaskId;
  let statusToWrite = nextStatus;
  if (
    statusToWrite === "todo" &&
    parentTaskId &&
    (await db.getTask(parentTaskId))?.status !== "done"
  ) {
    statusToWrite = "todo";
  }

  const shouldStart =
    statusToWrite === "in_progress" &&
    task.status !== "in_progress" &&
    (!parentTaskId || (await db.getTask(parentTaskId))?.status === "done");

  if (statusToWrite === "in_progress" && parentTaskId) {
    const parent = await db.getTask(parentTaskId);
    if (parent && parent.status !== "done") {
      throw new TaskUpdateError("Parent task is not done yet", 409);
    }
  }

  const updated = await db.updateTask(taskId, {
    status: statusToWrite,
    priority: nextPriority,
    ...(patch.parentTaskId !== undefined ? { parentTaskId: patch.parentTaskId } : {}),
    editRequested: statusToWrite === "needs_you" ? task.editRequested : false,
  });
  if (!updated) {
    throw new TaskUpdateError("Not found", 404);
  }

  await db.insertTaskEvent({
    taskId,
    type: "updated",
    payload: {
      status: updated.status,
      priority: updated.priority,
      parentTaskId: updated.parentTaskId,
    },
  });

  if (task.status === "needs_you" && updated.status !== "needs_you") {
    const { cancelNeedsYouReminders } = await import("./notifications/emit");
    await cancelNeedsYouReminders(userId, { taskId });
  }
  if (updated.status === "needs_you" && task.status !== "needs_you") {
    const { emitTaskNeedsYou } = await import("./notifications/emit");
    await emitTaskNeedsYou({
      userId,
      taskId,
      refNumber: updated.refNumber,
      detail: updated.intention,
    });
  }

  if (shouldStart) {
    await startPromotedTasks(userId, [taskId]);
    return db.getTask(taskId);
  }

  return updated;
}
