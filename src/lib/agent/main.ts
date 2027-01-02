import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  loadModelAttachments,
  messageTextWithAttachments,
} from "../attachments/model";
import { attachmentsFromPayload, toPublicAttachment } from "../attachments/public";
import { formatErrorForUser } from "../format-error";
import { isAvailableModelId } from "../models";
import { getAgentProvider } from "./get-provider";
import { defaultModelForCurrentAuth } from "./default-model";
import { runWithDefaultMainModel, runWithUserModels } from "./model-context";
import {
  consumeSharedModelFallbackNotice,
  runWithSharedModelFallback,
  sharedModelFallbackNoticeText,
} from "./shared-model-fallback";
import { getUserModelSettings, resolveEffectiveModels } from "../model-settings";
import type { RecentMessage } from "./provider";
import { startApprovedTask } from "./start-task";
import { cancelNeedsYouReminders } from "../notifications/emit";
import { runWithUsageContext } from "../usage-context";
import { runWithUserGatewayKey } from "../ai-gateway-key";
import { insertReplyProgress } from "./reply-progress";
import {
  inReplyToId,
  isReplyProgressMessage,
  isUserChatMessage,
  withInReplyTo,
} from "../reply-progress";
import { runMainLoop, runPublicWebPhase } from "./main-loop";
import {
  formatQuotedUserMessage,
  replyQuoteFromPayload,
} from "../reply-quote";
import { messageHasChatReply } from "../reply-progress";
import {
  createTurnDeadline,
  isTurnDeadlineError,
  mainTurnBudgetMs,
  runWithTurnDeadline,
} from "./turn-deadline";
import { STALE_REPLY_ERROR } from "../stale-replies";

const RECENT_MESSAGE_LIMIT = 12;

type StoredHistoryMessage = {
  id: string;
  role: string;
  kind: string;
  content: string;
  taskId: string | null;
  payload?: Record<string, unknown> | null;
  tainted?: boolean | null;
};

function recentWindow(
  history: StoredHistoryMessage[],
  currentMessageId: string,
): StoredHistoryMessage[] {
  return history
    .filter(
      (row) => row.id !== currentMessageId && !isReplyProgressMessage(row),
    )
    .slice(-RECENT_MESSAGE_LIMIT);
}

function recentHistory(window: StoredHistoryMessage[]): RecentMessage[] {
  return window
    .filter((row) => row.kind !== "error")
    .map((row) => ({
      id: row.id,
      role: row.role,
      kind: row.kind,
      content: formatQuotedUserMessage(
        messageTextWithAttachments(
          row.content,
          attachmentsFromPayload(row.payload),
        ),
        replyQuoteFromPayload(row.payload),
      ),
      taskId: row.taskId,
      tainted: row.tainted === true,
    }));
}

function inFlightUserMessages(
  history: StoredHistoryMessage[],
  currentMessageId: string,
): Array<{ id: string; content: string }> {
  const replied = new Set(
    history
      .filter((row) => !isReplyProgressMessage(row) && !isUserChatMessage(row))
      .map((row) => inReplyToId(row.payload))
      .filter((value): value is string => Boolean(value)),
  );
  return history
    .filter(
      (row) =>
        isUserChatMessage(row) &&
        row.id !== currentMessageId &&
        !replied.has(row.id),
    )
    .map((row) => ({
      id: row.id,
      content: formatQuotedUserMessage(
        messageTextWithAttachments(
          row.content,
          attachmentsFromPayload(row.payload),
        ),
        replyQuoteFromPayload(row.payload),
      ),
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

export async function runMainRouter(
  userId: string,
  messageId: string,
  options?: { continued?: boolean },
) {
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithSharedModelFallback(() =>
      runWithUserModels(userId, "main", () =>
        runMainRouterInContext(userId, messageId, options?.continued === true),
      ),
    ),
  );
}

async function insertMainErrorReply(
  userId: string,
  message: {
    id: string;
    tainted?: boolean | null;
  },
  history: StoredHistoryMessage[],
  error: unknown,
  extraPayload?: Record<string, unknown>,
) {
  const db = createScopedDb(userId);
  const formatted = formatErrorForUser(error);
  const window = recentWindow(history, message.id);
  const stored = await db.listMessageAttachments(message.id);
  const latest = await db.getMessage(message.id);
  await db.insertMessage({
    role: "assistant",
    kind: "error",
    content: formatted.content,
    tainted:
      latest?.tainted === true ||
      message.tainted === true ||
      stored.length > 0 ||
      window.some((row) => row.tainted === true),
    payload: withInReplyTo(message.id, {
      errorName: formatted.errorName,
      statusCode: formatted.statusCode ?? null,
      message: formatted.message,
      ...extraPayload,
    }),
  });
}

async function runMainRouterInContext(
  userId: string,
  messageId: string,
  continued: boolean,
) {
  const db = createScopedDb(userId);
  const message = await db.getMessage(messageId);
  if (!message) return;
  if (message.thread && message.thread !== "main") return;

  const history = await db.listMainMessages();
  if (messageHasChatReply(history, message.id)) return;

  const deadline = createTurnDeadline(mainTurnBudgetMs(continued));
  try {
    const { getSharedCreditStatus, insertSharedCreditCapChatMessage } = await import(
      "../shared-credit"
    );
    const credit = await getSharedCreditStatus(userId);
    if (credit.blocked) {
      await insertSharedCreditCapChatMessage({
        userId,
        inReplyTo: message.id,
        capUsd: credit.capUsd,
      });
      return;
    }
    await insertReplyProgress(userId, message.id, "thinking");
    await runWithTurnDeadline(deadline, () =>
      routeMainMessage(userId, message, history),
    );
  } catch (error) {
    const latestHistory = await db.listMainMessages();
    if (messageHasChatReply(latestHistory, message.id)) return;
    const { isSharedCreditCapError, insertSharedCreditCapChatMessage } = await import(
      "../shared-credit"
    );
    if (isSharedCreditCapError(error)) {
      await insertSharedCreditCapChatMessage({
        userId,
        inReplyTo: message.id,
        capUsd: error.capUsd,
      });
      return;
    }
    const { isOwnerGatewayBudgetError, ownerGatewayBudgetMessage } = await import(
      "../owner-gateway-budget"
    );
    if (isOwnerGatewayBudgetError(error)) {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: ownerGatewayBudgetMessage(
          error instanceof Error && "capUsd" in error
            ? Number((error as { capUsd?: number }).capUsd)
            : undefined,
        ),
        payload: { ownerGatewayBudget: true, inReplyTo: message.id },
      });
      return;
    }
    if (isTurnDeadlineError(error) || deadline.expired()) {
      if (!continued) {
        try {
          const { continueMainTurnInBackground } = await import("./continue-main-turn");
          await continueMainTurnInBackground(userId, message.id);
          return;
        } catch (handoffError) {
          console.error("[busyboy] Failed to continue Main turn", handoffError);
        }
      }
      try {
        await insertMainErrorReply(
          userId,
          message,
          latestHistory,
          new Error(STALE_REPLY_ERROR),
          { staleReply: true, recovery: "resend" },
        );
      } catch (insertError) {
        console.error("[busyboy] Failed to write Main timeout reply", insertError);
      }
      return;
    }
    const { isGatewayInsufficientFundsError } = await import("../format-error");
    if (isGatewayInsufficientFundsError(error)) {
      try {
        const { insertGatewayCreditChatMessage } = await import("../gateway-credit");
        await insertGatewayCreditChatMessage({
          userId,
          inReplyTo: message.id,
          error,
          tainted: message.tainted === true,
        });
      } catch (insertError) {
        console.error("[busyboy] Failed to write Gateway credit reply", insertError);
      }
      return;
    }
    console.error("[busyboy] Main router failed", error);
    try {
      await insertMainErrorReply(userId, message, history, error);
    } catch (insertError) {
      console.error("[busyboy] Failed to write Main error reply", insertError);
    }
  } finally {
    deadline.dispose();
  }
}

async function routeMainMessage(
  userId: string,
  message: {
    id: string;
    content: string;
    payload?: Record<string, unknown> | null;
    tainted?: boolean | null;
  },
  history: StoredHistoryMessage[],
) {
  const db = createScopedDb(userId);
  const stored = await db.listMessageAttachments(message.id);
  const publicAttachments = stored.map(toPublicAttachment);
  const typed = message.content.trim();
  const content = typed || (publicAttachments.length > 0 ? "(attachment)" : message.content);
  const window = recentWindow(history, message.id);
  const recentMessages = recentHistory(window);
  const historyTainted =
    message.tainted === true || window.some((row) => row.tainted === true);
  // Public web tools see only the typed request, before memories, history,
  // attachment bytes, or connector results are loaded into the private loop.
  const retrieval = await runPublicWebPhase({
    userId,
    messageId: message.id,
    message: content,
  });
  const retrievalTainted =
    retrieval.sources.length > 0 ||
    Boolean(retrieval.brief && retrieval.searched && !retrieval.failed);
  const attachments = await loadModelAttachments(
    userId,
    stored.map((row) => row.id),
  );
  if (attachments.length > 0 || retrievalTainted) {
    await db.markMessageTainted(message.id);
    message.tainted = true;
  }
  const quoted = replyQuoteFromPayload(message.payload);
  const loop = await runMainLoop({
    userId,
    messageId: message.id,
    message: content,
    quotedContext: quoted
      ? formatQuotedUserMessage(content, quoted)
      : undefined,
    recentMessages,
    attachments,
    retrieval,
    historyTainted,
    inFlightUserMessages: inFlightUserMessages(history, message.id),
  });
  const latestHistory = await db.listMainMessages();
  if (messageHasChatReply(latestHistory, message.id)) return;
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
    tainted: loop.tainted || loop.sources.length > 0,
  });
  const fallbackNotice = consumeSharedModelFallbackNotice(userId);
  if (fallbackNotice) {
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: sharedModelFallbackNoticeText(fallbackNotice),
      payload: withInReplyTo(message.id, {
        sharedModelFallback: true,
        fromModel: fallbackNotice.fromModel,
        toModel: fallbackNotice.toModel,
        detail: fallbackNotice.detail,
      }),
    });
  }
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
    const { clearTaskApproval } = await import("./task-approval");
    await clearTaskApproval(userId, taskId);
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
    const { clearTaskApproval } = await import("./task-approval");
    await clearTaskApproval(userId, taskId);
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
    const { recordTaskApproval } = await import("./task-approval");
    await recordTaskApproval(userId, taskId);
    return task;
  }
  if (task.status === "failed") {
    await claimApprovedTaskRetry(userId, taskId);
    await startApprovedTask(userId, taskId);
    return db.getTask(taskId);
  }
  if (task.status === "needs_you" && task.needsYouAction) {
    const { executeNeedsYouAction } = await import("../task-recovery");
    return executeNeedsYouAction(userId, taskId);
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
      const { recordTaskApproval } = await import("./task-approval");
      await recordTaskApproval(userId, taskId);
      return current;
    }
    throw new Error(`Cannot approve a task in status ${current?.status ?? "missing"}`);
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  const { recordTaskApproval } = await import("./task-approval");
  await recordTaskApproval(userId, taskId);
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
  const retryable =
    task.status === "failed" ||
    (task.status === "needs_you" && !task.editRequested);
  if (!retryable || task.editRequested) {
    throw new Error(`Cannot retry a task in status ${task.status}`);
  }
  const ranBefore =
    task.status === "failed" ||
    Boolean(task.result?.trim()) ||
    task.currentStep > 0;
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

  const claimed = await db.claimTaskApproval(taskId, ["needs_you", "failed"]);
  if (!claimed) {
    throw new Error("Cannot retry a task that is no longer waiting");
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  const { recordTaskApproval } = await import("./task-approval");
  await recordTaskApproval(userId, taskId);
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
    settings = resolveEffectiveModels({ fallback: defaultModelForCurrentAuth() });
  }

  const defaultModel = defaultModelForCurrentAuth();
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
