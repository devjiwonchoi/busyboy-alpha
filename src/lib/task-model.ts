export const TASK_STATUSES = [
  "needs_you",
  "in_progress",
  "todo",
  "done",
  "canceled",
] as const;

export const TASK_PRIORITIES = [
  "urgent",
  "high",
  "medium",
  "low",
  "none",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const DEFAULT_TASK_PRIORITY: TaskPriority = "medium";

export const STATUS_LABELS: Record<TaskStatus, string> = {
  needs_you: "Needs You",
  in_progress: "In Progress",
  todo: "Todo",
  done: "Done",
  canceled: "Canceled",
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "None",
};

const STATUS_RANK: Record<TaskStatus, number> = {
  needs_you: 0,
  in_progress: 1,
  todo: 2,
  done: 3,
  canceled: 4,
};

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

const LEGACY_STATUS_MAP: Record<string, TaskStatus> = {
  pending_confirmation: "needs_you",
  editing: "needs_you",
  held: "todo",
  approved: "in_progress",
  running: "in_progress",
  completed: "done",
  failed: "canceled",
};

const LEGACY_PRIORITY_MAP: Record<number, TaskPriority> = {
  1: "urgent",
  2: "high",
  3: "medium",
  4: "low",
  5: "none",
};

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === "string" && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export function normalizeStatus(value: unknown): TaskStatus {
  if (isTaskStatus(value)) return value;
  if (typeof value === "string" && LEGACY_STATUS_MAP[value]) {
    return LEGACY_STATUS_MAP[value];
  }
  return "todo";
}

export function normalizePriority(value: unknown): TaskPriority {
  if (isTaskPriority(value)) return value;
  if (typeof value === "number" && LEGACY_PRIORITY_MAP[value]) {
    return LEGACY_PRIORITY_MAP[value];
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    return LEGACY_PRIORITY_MAP[Number(value)] ?? DEFAULT_TASK_PRIORITY;
  }
  return DEFAULT_TASK_PRIORITY;
}

export function isClosedStatus(status: TaskStatus): boolean {
  return status === "done" || status === "canceled";
}

export function isWorkingStatus(status: TaskStatus): boolean {
  return status === "needs_you" || status === "in_progress";
}

export function isUnfinishedStatus(status: TaskStatus): boolean {
  return status !== "done";
}

export function compareTasks(
  a: { status: string; priority: unknown; createdAt?: Date | string | null },
  b: { status: string; priority: unknown; createdAt?: Date | string | null },
): number {
  const statusDelta = STATUS_RANK[normalizeStatus(a.status)] - STATUS_RANK[normalizeStatus(b.status)];
  if (statusDelta !== 0) return statusDelta;
  const priorityDelta =
    PRIORITY_RANK[normalizePriority(a.priority)] - PRIORITY_RANK[normalizePriority(b.priority)];
  if (priorityDelta !== 0) return priorityDelta;
  const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  return aTime - bTime;
}

export function sortTasks<T extends { status: string; priority: unknown; createdAt?: Date | string | null }>(
  rows: T[],
): T[] {
  return [...rows].sort(compareTasks);
}

export function parseTaskRefs(message: string): number[] {
  const refs: number[] = [];
  const seen = new Set<number>();
  for (const match of message.matchAll(/#(\d+)\b/g)) {
    const value = Number(match[1]);
    if (!Number.isInteger(value) || value <= 0 || seen.has(value)) continue;
    seen.add(value);
    refs.push(value);
  }
  return refs;
}

export function matchTaskByRef<T extends { refNumber?: number | null }>(
  message: string,
  tasks: T[],
): T | null {
  const refs = parseTaskRefs(message);
  for (const ref of refs) {
    const match = tasks.find((task) => task.refNumber === ref);
    if (match) return match;
  }
  return null;
}

export function resolveTargetTaskId(
  target: string | undefined,
  tasks: Array<{ id: string; refNumber?: number | null }>,
): string | undefined {
  if (!target) return undefined;
  const trimmed = target.trim();
  const byId = tasks.find((task) => task.id === trimmed);
  if (byId) return byId.id;
  const refMatch = trimmed.match(/^#?(\d+)$/);
  if (!refMatch) return undefined;
  const refNumber = Number(refMatch[1]);
  return tasks.find((task) => task.refNumber === refNumber)?.id;
}

export type ListTaskLike = {
  id: string;
  status: string;
  parentTaskId?: string | null;
};

export function isBlockedTodo(
  task: ListTaskLike,
  tasks: ListTaskLike[],
): boolean {
  if (normalizeStatus(task.status) !== "todo" || !task.parentTaskId) return false;
  const parent = tasks.find((row) => row.id === task.parentTaskId);
  if (!parent) return false;
  return isUnfinishedStatus(normalizeStatus(parent.status));
}

export function visibleListTasks<T extends ListTaskLike>(
  tasks: T[],
  showClosed: boolean,
): T[] {
  return tasks.filter((task) => {
    if (isBlockedTodo(task, tasks)) return false;
    const status = normalizeStatus(task.status);
    if (!showClosed && isClosedStatus(status)) return false;
    return true;
  });
}

export function workingTaskCount(tasks: Array<{ status: string }>): number {
  return tasks.filter((task) => isWorkingStatus(normalizeStatus(task.status))).length;
}

export function activeTaskCount(tasks: Array<{ status: string }>): number {
  return tasks.filter((task) => normalizeStatus(task.status) === "in_progress").length;
}

export function needsYouTaskCount(tasks: Array<{ status: string }>): number {
  return tasks.filter((task) => normalizeStatus(task.status) === "needs_you").length;
}

export function taskTitle(task: { intention?: string | null; endState?: string | null }): string {
  const intention = task.intention?.trim();
  if (intention) return intention.split("\n")[0] ?? intention;
  return task.endState?.trim() || "Untitled";
}
