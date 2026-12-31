import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  loadModelAttachments,
  messageTextWithAttachments,
} from "../attachments/model";
import { attachmentsFromPayload, toPublicAttachment } from "../attachments/public";
import { formatErrorForUser } from "../format-error";
import { gatewayModel } from "../env";
import { isAvailableModelId } from "../models";
import { getAgentProvider } from "./get-provider";
import { runWithDefaultMainModel, runWithUserModels } from "./model-context";
import { getUserModelSettings, resolveEffectiveModels } from "../model-settings";
import type { RecentMessage } from "./provider";
import { startApprovedTask } from "./start-task";
import { cancelNeedsYouReminders } from "../notifications/emit";
import { runWithUsageContext } from "../usage-context";
import { runWithUserGatewayKey } from "../ai-gateway-key";
import { insertReplyProgress } from "./reply-progress";
import { isReplyProgressMessage, withInReplyTo } from "../reply-progress";
import { runMainLoop, runPublicWebPhase } from "./main-loop";

const RECENT_MESSAGE_LIMIT = 12;

function recentHistory(
  history: Array<{
    id: string;
    role: string;
    kind: string;
    content: string;
    taskId: string | null;
    payload?: Record<string, unknown> | null;
  }>,
  currentMessageId: string,
): RecentMessage[] {
  return history
    .filter(
      (row) =>
        row.id !== currentMessageId &&
        row.kind !== "error" &&
        !isReplyProgressMessage(row),
    )
    .slice(-RECENT_MESSAGE_LIMIT)
    .map((row) => ({
      role: row.role,
      kind: row.kind,
      content: messageTextWithAttachments(
        row.content,
        attachmentsFromPayload(row.payload),
      ),
      taskId: row.taskId,
    }));
}

const COPY = {
  noAwaiting: "There is no task waiting for confirmation.",
  supplemented: (intention: string) => `Added that detail to “${intention}”.`,
  held: "Held. The task will wait until you resume it.",
  edit: "Send the change you want. I will update the end state and ask again.",
  approved: "Approved. Work is starting.",
  retrying: "Retrying the approved task.",
  needTypedApproval:
    "To start the task, approve it on the confirmation card or type that you approve.",
};

export async function runMainRouter(userId: string, messageId: string) {
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithUserModels(userId, "main", () => runMainRouterInContext(userId, messageId)),
  );
}

async function runMainRouterInContext(userId: string, messageId: string) {
  const db = createScopedDb(userId);
  const message = await db.getMessage(messageId);
  if (!message) return;
  if (message.thread && message.thread !== "main") return;

  try {
    await insertReplyProgress(userId, message.id, "thinking");
    const history = await db.listMainMessages();
    await routeMainMessage(userId, message, history);
  } catch (error) {
    console.error("[busyboy] Main router failed", error);
    const formatted = formatErrorForUser(error);
    try {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: formatted.content,
        payload: withInReplyTo(message.id, {
          errorName: formatted.errorName,
          statusCode: formatted.statusCode ?? null,
          message: formatted.message,
        }),
      });
    } catch (insertError) {
      console.error("[busyboy] Failed to write Main error reply", insertError);
    }
  }
}

async function routeMainMessage(
  userId: string,
  message: { id: string; content: string; payload?: Record<string, unknown> | null },
  history: Array<{
    id: string;
    role: string;
    kind: string;
    content: string;
    taskId: string | null;
    payload?: Record<string, unknown> | null;
  }>,
) {
  const db = createScopedDb(userId);
  const stored = await db.listMessageAttachments(message.id);
  const publicAttachments = stored.map(toPublicAttachment);
  const typed = message.content.trim();
  const content = typed || (publicAttachments.length > 0 ? "(attachment)" : message.content);
  const recentMessages = recentHistory(history, message.id);
  // Public web tools see only the typed request, before memories, history,
  // attachment bytes, or connector results are loaded into the private loop.
  const retrieval = await runPublicWebPhase({
    userId,
    messageId: message.id,
    message: content,
  });
  const attachments = await loadModelAttachments(
    userId,
    stored.map((row) => row.id),
  );
  const loop = await runMainLoop({
    userId,
    messageId: message.id,
    message: content,
    recentMessages,
    attachments,
    retrieval,
  });
  const reply = loop.toolErrors.length
    ? [loop.text, ...loop.toolErrors.filter((error) => !loop.text.includes(error))]
        .filter(Boolean)
        .join("\n\n")
    : loop.text;
  await db.insertMessage({
    role: "assistant",
    kind: loop.toolErrors.length && !loop.text ? "error" : "assistant",
    content: reply || "Done.",
    payload: withInReplyTo(
      message.id,
      loop.sources.length > 0 ? { sources: loop.sources } : null,
    ),
  });
}

export async function applyConfirmation(
  userId: string,
  taskId: string,
  action: "approve" | "edit" | "hold",
  edited?: { endState?: string; steps?: string[]; intention?: string },
  inReplyTo?: string,
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }

  if (action === "hold") {
    await db.updateTask(taskId, { status: "todo", editRequested: false });
    await db.setLatestConfirmationDecision(taskId, "hold");
    await cancelNeedsYouReminders(userId, { taskId });
    await db.insertTaskEvent({ taskId, type: "held" });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: COPY.held,
      taskId,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getTask(taskId);
  }

  if (action === "edit") {
    await db.updateTask(taskId, {
      status: "needs_you",
      editRequested: true,
      intention: edited?.intention ?? task.intention,
      endState: edited?.endState ?? task.endState,
      steps: edited?.steps ?? task.steps,
    });
    await db.setLatestConfirmationDecision(taskId, "edit");
    await cancelNeedsYouReminders(userId, { taskId });
    await db.insertTaskEvent({ taskId, type: "edit_requested" });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: COPY.edit,
      taskId,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getTask(taskId);
  }

  if (
    task.status === "in_progress" ||
    task.status === "ready_for_review" ||
    task.status === "done"
  ) {
    await db.setLatestConfirmationDecision(taskId, "approve");
    return task;
  }
  if (task.status !== "needs_you" && task.status !== "todo") {
    throw new Error(`Cannot approve a task in status ${task.status}`);
  }
  if (task.parentTaskId) {
    const parent = await db.getTask(task.parentTaskId);
    if (parent && parent.status !== "done") {
      throw new Error("Cannot approve a task whose parent is not done");
    }
  }

  const claimed = await db.claimTaskApproval(taskId);
  if (!claimed) {
    const current = await db.getTask(taskId);
    if (
      current &&
      (current.status === "in_progress" ||
        current.status === "ready_for_review" ||
        current.status === "done")
    ) {
      await db.setLatestConfirmationDecision(taskId, "approve");
      return current;
    }
    throw new Error(`Cannot approve a task in status ${current?.status ?? "missing"}`);
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  await cancelNeedsYouReminders(userId, { taskId });
  await db.insertTaskEvent({ taskId, type: "approved" });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: COPY.approved,
    taskId,
    payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
  });
  await startApprovedTask(userId, taskId);
  return db.getTask(taskId);
}

export async function claimApprovedTaskRetry(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }
  if (task.status !== "needs_you" || task.editRequested) {
    throw new Error(`Cannot retry a task in status ${task.status}`);
  }
  const ranBefore = Boolean(task.result?.trim()) || task.currentStep > 0;
  if (!ranBefore) {
    throw new Error("Cannot retry a task that has not run yet");
  }
  const confirmation = await db.getLatestConfirmation(taskId);
  const decision = confirmation?.payload?.decision;
  if (decision === "hold" || decision === "edit") {
    throw new Error("Cannot retry a task that is not approved");
  }
  if (decision !== "approve" && decision != null) {
    throw new Error("Cannot retry a task that is not approved");
  }
  if (task.parentTaskId) {
    const parent = await db.getTask(task.parentTaskId);
    if (parent && parent.status !== "done") {
      throw new Error("Cannot retry a task whose parent is not done");
    }
  }

  const claimed = await db.claimTaskApproval(taskId);
  if (!claimed) {
    throw new Error("Cannot retry a task that is no longer waiting");
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  await cancelNeedsYouReminders(userId, { taskId });
  await db.insertTaskEvent({ taskId, type: "retried" });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: COPY.retrying,
    taskId,
  });
  return claimed;
}

export async function retryApprovedTask(userId: string, taskId: string) {
  await claimApprovedTaskRetry(userId, taskId);
  await startApprovedTask(userId, taskId);
  return createScopedDb(userId).getTask(taskId);
}

async function compactMainWithActiveModel(userId: string) {
  const db = createScopedDb(userId);
  const history = await db.listMainMessages();
  if (history.length < 12) return null;
  const transcript = history
    .filter((row) => !isReplyProgressMessage(row))
    .map((row) => `${row.role}: ${row.content}`)
    .join("\n");
  const summary = await getAgentProvider().compact({ transcript });
  await db.insertMemory({ scope: "global", content: summary });
  return summary;
}

export async function compactMain(userId: string) {
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithUserGatewayKey(userId, () => compactMainForUser(userId)),
  );
}

async function compactMainForUser(userId: string) {
  let settings;
  try {
    settings = await getUserModelSettings(userId);
  } catch (error) {
    console.error("[busyboy] Failed to load user model settings for compaction", error);
    settings = resolveEffectiveModels({});
  }

  const defaultModel = gatewayModel();
  const savedModel = settings.effectiveMainModel;
  const savedAvailable = await isAvailableModelId(savedModel);

  if (!savedAvailable) {
    console.error(
      "[busyboy] Saved compaction model is unavailable, falling back to operator default",
      { userId, savedModel, defaultModel },
    );
    return runWithDefaultMainModel(() => compactMainWithActiveModel(userId));
  }

  try {
    return await runWithUserModels(userId, "main", () =>
      compactMainWithActiveModel(userId),
    );
  } catch (error) {
    if (savedModel === defaultModel) throw error;
    console.error(
      "[busyboy] User model compaction failed, retrying with operator default",
      error,
    );
    return runWithDefaultMainModel(() => compactMainWithActiveModel(userId));
  }
}
