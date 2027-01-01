import "server-only";

import { createScopedDb } from "../db/scoped";
import { chatCardText, notificationBody, notificationTitle, notificationUrl } from "./copy";
import { sendPushToUser } from "./push";
import { shouldNotifyTaskState, taskPushDedupeKey } from "./triggers";
import {
  clampReminderMinutes,
  DEFAULT_REMINDER_MINUTES,
  REMINDER_EVENT_TYPES,
  notificationTag,
  type EmitUserEventInput,
  type NotificationPayload,
  type UserEventType,
} from "./types";

async function reminderMinutesFor(userId: string): Promise<number> {
  const settings = await createScopedDb(userId).getUserSettings();
  return clampReminderMinutes(settings?.reminderMinutes ?? DEFAULT_REMINDER_MINUTES);
}

function defaultDedupeKey(input: EmitUserEventInput): string | null {
  if (input.dedupeKey?.trim()) return input.dedupeKey.trim();
  if (input.connectorActionId) return `${input.type}:connector:${input.connectorActionId}`;
  if (input.projectPlanId) return `${input.type}:plan:${input.projectPlanId}`;
  if (input.taskId) return `${input.type}:task:${input.taskId}`;
  return null;
}

export async function emitUserEvent(
  userId: string,
  input: EmitUserEventInput,
): Promise<{ id: string; delivered: boolean } | null> {
  try {
    const db = createScopedDb(userId);
    const title = input.title?.trim() || notificationTitle(input.type);
    const body =
      input.detail && input.title
        ? input.detail.trim()
        : notificationBody({
            type: input.type,
            refNumber: input.refNumber,
            detail: input.detail,
          });
    const url = notificationUrl({
      type: input.type,
      refNumber: input.refNumber,
      taskId: input.taskId,
      messageId: input.messageId,
    });
    const reminderEligible =
      input.reminder !== false && REMINDER_EVENT_TYPES.includes(input.type);
    const minutes = reminderEligible ? await reminderMinutesFor(userId) : null;
    const reminderDueAt =
      reminderEligible && minutes !== null
        ? new Date(Date.now() + minutes * 60_000)
        : null;

    const { row, inserted } = await db.insertNotifyEvent({
      type: input.type,
      title,
      body,
      url,
      taskId: input.taskId,
      projectId: input.projectId,
      projectPlanId: input.projectPlanId,
      connectorActionId: input.connectorActionId,
      messageId: input.messageId,
      dedupeKey: defaultDedupeKey(input),
      reminderDueAt,
    });
    if (!inserted) {
      return { id: row.id, delivered: false };
    }

    if (!input.skipChatCard) {
      const card = await db.insertMessage({
        role: "assistant",
        kind: "status",
        content: chatCardText({
          type: input.type,
          refNumber: input.refNumber,
          detail: input.detail,
        }),
        taskId: input.taskId ?? null,
        payload: {
          eventType: input.type,
          url,
          taskId: input.taskId ?? null,
          connectorActionId: input.connectorActionId ?? null,
          refNumber: input.refNumber ?? null,
        },
      });
      if (!input.messageId) {
        input.messageId = card.id;
      }
    }

    const payload: NotificationPayload = {
      title,
      body,
      url: notificationUrl({
        type: input.type,
        refNumber: input.refNumber,
        taskId: input.taskId,
        messageId: input.messageId,
      }),
      eventType: input.type,
      taskId: input.taskId ?? null,
      messageId: input.messageId ?? null,
      tag: notificationTag({
        taskId: input.taskId,
        state: input.type,
        fallback: input.connectorActionId ?? input.projectPlanId ?? input.messageId,
      }),
      badge: await db.countNeedsYouItems(),
    };
    await sendPushToUser(userId, payload);
    return { id: row.id, delivered: true };
  } catch (error) {
    console.error("[busyboy] Failed to emit user event", error);
    return null;
  }
}

export async function cancelNeedsYouReminders(
  userId: string,
  input: {
    taskId?: string | null;
    connectorActionId?: string | null;
    projectPlanId?: string | null;
    messageId?: string | null;
  },
): Promise<number> {
  try {
    return await createScopedDb(userId).markNotifyEventsAnswered(input);
  } catch (error) {
    console.error("[busyboy] Failed to cancel Needs You reminders", error);
    return 0;
  }
}

export async function emitTaskNeedsYou(input: {
  userId: string;
  taskId: string;
  refNumber?: number | null;
  messageId?: string | null;
  detail?: string | null;
  title?: string | null;
  planChange?: boolean;
}) {
  const task = await createScopedDb(input.userId).getTask(input.taskId);
  if (task && !shouldNotifyTaskState(task.status) && task.status !== "needs_you") {
    return null;
  }
  if (task && (task.status === "in_progress" || task.status === "todo")) {
    return null;
  }
  const action = task?.needsYouAction ?? null;
  const rawTitle = input.title?.trim() ?? "";
  const genericTitle = !rawTitle || /^needs you$/i.test(rawTitle);
  const githubBlocked =
    action?.kind === "reconnect_github" ||
    /github/i.test(task?.loopError ?? "") ||
    /github write access is missing|reconnect github|connect github/i.test(input.detail ?? "");
  const githubConnected = githubBlocked
    ? await import("@/lib/github-connection").then((mod) =>
        mod.userHasGithubConnection(input.userId),
      )
    : false;
  const githubTitle = githubConnected ? "Reconnect GitHub" : "Connect GitHub";
  const githubTitlePassed = /^(reconnect|connect) github$/i.test(rawTitle);
  const title = githubBlocked && (genericTitle || githubTitlePassed)
    ? githubTitle
    : !genericTitle
      ? rawTitle
      : action?.label?.trim() ||
        task?.intention?.trim() ||
        (input.planChange ? "Plan changed" : "Needs you");
  const detail = githubBlocked
    ? `${task?.intention?.trim() || "This task"} is blocked. Tap to fix.`
    : input.detail?.trim() && input.detail.trim() !== title
      ? input.detail.trim()
      : action?.reason?.trim() || task?.loopError?.trim() || "Tap to review.";
  return emitUserEvent(input.userId, {
    type: input.planChange ? "plan_change" : "needs_you",
    taskId: input.taskId,
    refNumber: input.refNumber ?? task?.refNumber,
    messageId: input.messageId,
    title,
    detail,
    skipChatCard: true,
    dedupeKey: input.planChange
      ? `plan_change:task:${input.taskId}`
      : taskPushDedupeKey(input.taskId, "needs_you"),
  });
}

export async function emitTaskFailed(input: {
  userId: string;
  taskId: string;
  refNumber?: number | null;
  detail?: string | null;
}) {
  return emitUserEvent(input.userId, {
    type: "task_failed",
    taskId: input.taskId,
    refNumber: input.refNumber,
    detail: input.detail,
    skipChatCard: true,
    dedupeKey: `task_failed:task:${input.taskId}:${Date.now()}`,
  });
}

export async function emitPrEvent(input: {
  userId: string;
  type: Extract<UserEventType, "pr_ready" | "pr_merged" | "pr_closed">;
  taskId: string;
  refNumber?: number | null;
  detail?: string | null;
  skipChatCard?: boolean;
}) {
  const task =
    input.type === "pr_ready"
      ? await createScopedDb(input.userId).getTask(input.taskId)
      : null;
  return emitUserEvent(input.userId, {
    type: input.type,
    taskId: input.taskId,
    refNumber: input.refNumber ?? task?.refNumber,
    title: input.type === "pr_ready" ? "PR ready for review" : undefined,
    detail: input.detail?.trim() || task?.intention || input.detail,
    skipChatCard: input.skipChatCard ?? input.type === "pr_ready",
    reminder: false,
    dedupeKey:
      input.type === "pr_ready"
        ? taskPushDedupeKey(input.taskId, "ready_for_review")
        : `${input.type}:task:${input.taskId}`,
  });
}

export async function emitIrreversibleNeedsYou(input: {
  userId: string;
  messageId: string;
  detail?: string | null;
}) {
  return emitUserEvent(input.userId, {
    type: "needs_you",
    messageId: input.messageId,
    detail: input.detail,
    skipChatCard: true,
    dedupeKey: `needs_you:irreversible:${input.messageId}`,
  });
}

export async function emitConnectorNeedsYou(input: {
  userId: string;
  connectorActionId: string;
  messageId?: string | null;
  detail?: string | null;
}) {
  return emitUserEvent(input.userId, {
    type: "needs_you",
    connectorActionId: input.connectorActionId,
    messageId: input.messageId,
    detail: input.detail,
    skipChatCard: true,
    dedupeKey: `needs_you:connector:${input.connectorActionId}`,
  });
}

export async function emitProjectPlanNeedsYou(input: {
  userId: string;
  projectId: string;
  projectPlanId: string;
  messageId?: string | null;
  detail?: string | null;
}) {
  const name = input.detail?.trim() || "this project";
  return emitUserEvent(input.userId, {
    type: "needs_you",
    projectId: input.projectId,
    projectPlanId: input.projectPlanId,
    messageId: input.messageId,
    title: "Needs you",
    detail: `Approve or edit the ${name} roadmap.`,
    skipChatCard: true,
    dedupeKey: `needs_you:plan:${input.projectPlanId}:${input.messageId ?? "card"}`,
  });
}
