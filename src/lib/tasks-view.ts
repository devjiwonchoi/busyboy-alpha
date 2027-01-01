import {
  isClosedStatus,
  normalizeStatus,
  type TaskStatus,
} from "@/lib/task-model";

export type TasksView = "projects" | "all";

export function parseTasksView(value: string | null | undefined): TasksView {
  return value === "all" ? "all" : "projects";
}

const ALL_VIEW_RANK: Record<TaskStatus, number> = {
  needs_you: 0,
  ready_for_review: 0,
  failed: 0,
  in_progress: 1,
  todo: 2,
  done: 3,
  canceled: 3,
};

export function allViewStatusRank(status: string): number {
  return ALL_VIEW_RANK[normalizeStatus(status)];
}

export function sortAllViewTasks<
  T extends { status: string; createdAt?: Date | string | null },
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const rankDelta = allViewStatusRank(a.status) - allViewStatusRank(b.status);
    if (rankDelta !== 0) return rankDelta;
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aTime - bTime;
  });
}

export function isDoneTask(status: string): boolean {
  return isClosedStatus(normalizeStatus(status));
}

export function isNeedsYouTask(status: string): boolean {
  const normalized = normalizeStatus(status);
  return normalized === "needs_you" || normalized === "ready_for_review";
}

export function listNeedsYouCount(
  tasks: Array<{ status: string }>,
): number {
  return tasks.filter((task) => isNeedsYouTask(task.status)).length;
}

export const TASK_STATE_LABELS: Record<TaskStatus, string> = {
  needs_you: "Needs you",
  in_progress: "In progress",
  ready_for_review: "Needs you",
  failed: "Failed",
  todo: "Next",
  done: "Done",
  canceled: "Canceled",
};

export function taskStateLabel(status: string): string {
  return TASK_STATE_LABELS[normalizeStatus(status)];
}
