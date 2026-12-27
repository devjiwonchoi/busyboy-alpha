import "server-only";

import { createScopedDb } from "../db/scoped";
import { formatErrorForUser } from "../format-error";
import { getAgentProvider } from "./get-provider";
import { normalizeEndState } from "./language";
import { startApprovedTask } from "./start-task";

export async function runMainRouter(userId: string, messageId: string) {
  const db = createScopedDb(userId);
  const history = await db.listMessages();
  const message = history.find((row) => row.id === messageId);
  if (!message) return;

  try {
    await routeMainMessage(userId, message.content);
  } catch (error) {
    console.error("[busyboy] Main router failed", error);
    const formatted = formatErrorForUser(error);
    try {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: formatted.content,
        payload: {
          errorName: formatted.errorName,
          statusCode: formatted.statusCode ?? null,
          message: formatted.message,
        },
      });
    } catch (insertError) {
      console.error("[busyboy] Failed to write Main error reply", insertError);
    }
  }
}

async function routeMainMessage(userId: string, content: string) {
  const db = createScopedDb(userId);
  const [activeTasks, awaiting] = await Promise.all([
    db.listActiveTasks(),
    db.listAwaitingConfirmation(),
  ]);
  const provider = getAgentProvider();
  const classification = await provider.classify({
    message: content,
    activeTasks: activeTasks.map((task) => ({
      id: task.id,
      intention: task.intention,
      status: task.status,
    })),
    awaiting: awaiting.map((task) => ({ id: task.id, intention: task.intention })),
  });

  if (classification.kind === "chat") {
    const memories = (await db.listMemories("global")).map((row) => row.content);
    const reply =
      classification.reply ??
      (await provider.chat({ message: content, memories }));
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: reply,
    });
    return;
  }

  if (classification.kind === "confirm_response") {
    const target = awaiting[0];
    if (!target) {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: "There is no task waiting for confirmation.",
      });
      return;
    }
    await applyConfirmation(userId, target.id, classification.confirmAction ?? "approve");
    return;
  }

  if (classification.kind === "supplement_active_task") {
    const target = activeTasks[0] ?? awaiting[0];
    if (!target) {
      await createPendingTask(userId, content);
      return;
    }
    const nextIntention = `${target.intention}\n${content}`;
    await db.updateTask(target.id, { intention: nextIntention });
    await db.insertTaskEvent({
      taskId: target.id,
      type: "supplemented",
      payload: { message: content },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: `Added that detail to “${target.intention}”.`,
      taskId: target.id,
    });
    return;
  }

  await createPendingTask(userId, content);
}

async function createPendingTask(userId: string, content: string) {
  const db = createScopedDb(userId);
  const provider = getAgentProvider();
  const memories = (await db.listMemories("global")).map((row) => row.content);
  const decomposition = await provider.decompose({ message: content, memories });
  const project = await db.getOrCreateProject(decomposition.projectName ?? "default");
  const task = await db.insertTask({
    projectId: project.id,
    intention: decomposition.intention,
    endState: normalizeEndState(decomposition.end_state, content),
    steps: decomposition.steps,
    priority: decomposition.priority,
    status: "pending_confirmation",
  });
  await db.insertTaskEvent({
    taskId: task.id,
    type: "created",
    payload: { end_state: task.endState, steps: task.steps },
  });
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
    },
  });
}

export async function applyConfirmation(
  userId: string,
  taskId: string,
  action: "approve" | "edit" | "hold",
  edited?: { endState?: string; steps?: string[]; intention?: string },
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }

  if (action === "hold") {
    await db.updateTask(taskId, { status: "held" });
    await db.insertTaskEvent({ taskId, type: "held" });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: "Held. The task will wait until you resume it.",
      taskId,
    });
    return db.getTask(taskId);
  }

  if (action === "edit") {
    await db.updateTask(taskId, {
      status: "editing",
      intention: edited?.intention ?? task.intention,
      endState: edited?.endState ?? task.endState,
      steps: edited?.steps ?? task.steps,
    });
    await db.insertTaskEvent({ taskId, type: "edit_requested" });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "Send the change you want. I will update the end state and ask again.",
      taskId,
    });
    return db.getTask(taskId);
  }

  if (task.status !== "pending_confirmation" && task.status !== "held" && task.status !== "editing") {
    throw new Error(`Cannot approve a task in status ${task.status}`);
  }

  await db.updateTask(taskId, { status: "approved" });
  await db.insertTaskEvent({ taskId, type: "approved" });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: "Approved. Work is starting.",
    taskId,
  });
  await startApprovedTask(userId, taskId);
  return db.getTask(taskId);
}

export async function compactMain(userId: string) {
  const db = createScopedDb(userId);
  const history = await db.listMessages();
  if (history.length < 12) return null;
  const transcript = history.map((row) => `${row.role}: ${row.content}`).join("\n");
  const summary = await getAgentProvider().compact({ transcript });
  await db.insertMemory({ scope: "global", content: summary });
  return summary;
}
