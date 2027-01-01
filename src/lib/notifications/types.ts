export const USER_EVENT_TYPES = [
  "needs_you",
  "plan_change",
  "task_failed",
  "pr_ready",
  "pr_merged",
  "pr_closed",
  "gateway_credit",
] as const;

export type UserEventType = (typeof USER_EVENT_TYPES)[number];

export const REMINDER_EVENT_TYPES: readonly UserEventType[] = [
  "needs_you",
  "plan_change",
  "task_failed",
];

export const DEFAULT_REMINDER_MINUTES = 30;
export const MIN_REMINDER_MINUTES = 0;
export const MAX_REMINDER_MINUTES = 24 * 60;

export type PushSubscriptionInput = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export type NotificationPayload = {
  title: string;
  body: string;
  url: string;
  eventType: UserEventType | "test" | "reminder";
  userId?: string | null;
  taskId?: string | null;
  messageId?: string | null;
  tag?: string | null;
  badge?: number | null;
};

export function notificationTag(input: {
  taskId?: string | null;
  state: string;
  fallback?: string | null;
}): string {
  const taskId = input.taskId?.trim();
  if (taskId) return `${taskId}:${input.state}`;
  const fallback = input.fallback?.trim();
  return fallback ? `${fallback}:${input.state}` : input.state;
}

export type EmitUserEventInput = {
  type: UserEventType;
  taskId?: string | null;
  projectId?: string | null;
  projectPlanId?: string | null;
  connectorActionId?: string | null;
  messageId?: string | null;
  refNumber?: number | null;
  title?: string | null;
  detail?: string | null;
  dedupeKey?: string | null;
  skipChatCard?: boolean;
  reminder?: boolean;
};

export function isUserEventType(value: unknown): value is UserEventType {
  return (
    typeof value === "string" &&
    (USER_EVENT_TYPES as readonly string[]).includes(value)
  );
}

export function clampReminderMinutes(value: unknown): number {
  const parsed =
    typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_REMINDER_MINUTES;
  return Math.min(
    MAX_REMINDER_MINUTES,
    Math.max(MIN_REMINDER_MINUTES, Math.floor(parsed)),
  );
}
