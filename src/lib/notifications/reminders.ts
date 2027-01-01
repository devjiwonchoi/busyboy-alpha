import "server-only";

import { and, isNull, lte } from "drizzle-orm";
import { getDb } from "../db/client";
import { createScopedDb } from "../db/scoped";
import { notifyEvents } from "../db/schema";
import { notificationBody, notificationTitle, notificationUrl } from "./copy";
import { cleanupExpiredPushSubscriptions, sendPushToUser } from "./push";
import { REMINDER_EVENT_TYPES } from "./types";

async function stillNeedsAnswer(event: {
  userId: string;
  taskId: string | null;
  connectorActionId: string | null;
  projectPlanId: string | null;
  messageId: string | null;
}): Promise<boolean> {
  const db = createScopedDb(event.userId);
  if (event.connectorActionId) {
    const action = await db.getConnectorAction(event.connectorActionId);
    return action?.status === "needs_you";
  }
  if (event.projectPlanId) {
    const plan = await db.getProjectPlan(event.projectPlanId);
    return plan?.status === "needs_you";
  }
  if (event.taskId) {
    const task = await db.getTask(event.taskId);
    return task?.status === "needs_you";
  }
  if (event.messageId) {
    const message = await db.getMessage(event.messageId);
    return Boolean(
      message?.kind === "confirmation" &&
        message.payload?.irreversibleAction &&
        !message.payload?.decision,
    );
  }
  return false;
}

export async function processDueReminders(now = new Date()): Promise<{
  sent: number;
  cancelled: number;
  cleaned: number;
}> {
  const db = await getDb();
  const due = await db
    .select()
    .from(notifyEvents)
    .where(
      and(
        isNull(notifyEvents.answeredAt),
        isNull(notifyEvents.reminderSentAt),
        lte(notifyEvents.reminderDueAt, now),
      ),
    );

  let sent = 0;
  let cancelled = 0;
  for (const event of due) {
    if (!REMINDER_EVENT_TYPES.includes(event.type as (typeof REMINDER_EVENT_TYPES)[number])) {
      await createScopedDb(event.userId).markNotifyEventsAnswered({
        taskId: event.taskId,
        connectorActionId: event.connectorActionId,
        projectPlanId: event.projectPlanId,
        messageId: event.messageId,
      });
      cancelled += 1;
      continue;
    }
    const waiting = await stillNeedsAnswer(event);
    if (!waiting) {
      await createScopedDb(event.userId).markNotifyEventsAnswered({
        taskId: event.taskId,
        connectorActionId: event.connectorActionId,
        projectPlanId: event.projectPlanId,
        messageId: event.messageId,
      });
      cancelled += 1;
      continue;
    }
    const claimed = await createScopedDb(event.userId).markNotifyReminderSent(event.id);
    if (!claimed) continue;

    const task = event.taskId
      ? await createScopedDb(event.userId).getTask(event.taskId)
      : null;
    const project = event.projectId
      ? await createScopedDb(event.userId).getProject(event.projectId)
      : null;
    const title = notificationTitle("reminder");
    const body = event.projectPlanId
      ? `${project?.name ?? "This project"} is still waiting for your answer.`
      : notificationBody({
          type: "reminder",
          refNumber: task?.refNumber,
        });
    const url = notificationUrl({
      type: "reminder",
      refNumber: task?.refNumber,
      taskId: event.taskId,
      messageId: event.messageId,
    });
    await createScopedDb(event.userId).insertMessage({
      role: "assistant",
      kind: "status",
      content: `${title}. ${body}`,
      taskId: event.taskId,
      payload: {
        eventType: "reminder",
        url,
        taskId: event.taskId,
        connectorActionId: event.connectorActionId,
        projectPlanId: event.projectPlanId,
      },
    });
    await sendPushToUser(event.userId, {
      title,
      body,
      url,
      eventType: "reminder",
      taskId: event.taskId,
      messageId: event.messageId,
    });
    sent += 1;
  }

  const cleaned = await cleanupExpiredPushSubscriptions();
  return { sent, cancelled, cleaned };
}
