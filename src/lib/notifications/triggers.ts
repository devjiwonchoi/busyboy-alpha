export const PUSH_NOTIFY_STATES = ["needs_you", "ready_for_review"] as const;

export type PushNotifyState = (typeof PUSH_NOTIFY_STATES)[number];

const SILENT_TASK_STATES = new Set([
  "in_progress",
  "todo",
  "done",
  "canceled",
  "recovering",
  "execute",
  "review",
  "iterate",
  "push",
  "moniterate",
  "implement",
  "self_review",
  "publish",
  "monitor",
  "fix_ci",
]);

export function shouldNotifyTaskState(status: string | null | undefined): boolean {
  const value = status?.trim() ?? "";
  if (!value) return false;
  if (SILENT_TASK_STATES.has(value)) return false;
  return value === "needs_you" || value === "ready_for_review";
}

export function taskPushDedupeKey(taskId: string, state: PushNotifyState): string {
  return `${state}:task:${taskId}`;
}
