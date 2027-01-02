import { normalizeStatus, TASK_STATUSES } from "@/lib/task-model";

export const TASK_LIST_STATES = [
  "needs_you",
  "in_progress",
  "ready_for_review",
  "done",
] as const;

export type TaskListState = (typeof TASK_LIST_STATES)[number];

export const TASK_LIST_STATE_LABELS: Record<TaskListState, string> = {
  needs_you: "Needs you",
  in_progress: "In progress",
  ready_for_review: "Ready for review",
  done: "Done",
};

export const TASK_LIST_STATE_RANK: Record<TaskListState, number> = {
  needs_you: 0,
  in_progress: 1,
  ready_for_review: 2,
  done: 3,
};

const LEGACY_STATUSES = [
  "pending_confirmation",
  "editing",
  "held",
  "approved",
  "running",
  "completed",
] as const;

export const TASK_LIST_STATUS_INPUTS = [...TASK_STATUSES, ...LEGACY_STATUSES] as const;

export type TaskListStateInput = {
  id?: string;
  parentTaskId?: string | null;
  status: string;
  prState?: string | null;
  prUrl?: string | null;
};

export function isDoneListState(state: TaskListState): boolean {
  return state === "done";
}

function codingSessionFinished(task: TaskListStateInput): boolean {
  if (normalizeStatus(task.status) === "canceled") return true;
  if (!task.prUrl) return true;
  const prState = task.prState?.trim() || null;
  return prState === "merged" || prState === "closed";
}

function descendantsOf(
  task: TaskListStateInput,
  related: TaskListStateInput[],
): TaskListStateInput[] {
  if (!task.id) return [];
  const children = related.filter((row) => row.parentTaskId === task.id);
  return children.flatMap((child) => [child, ...descendantsOf(child, related)]);
}

function workFinished(task: TaskListStateInput, related: TaskListStateInput[]): boolean {
  const status = normalizeStatus(task.status);
  if (status !== "done" && status !== "canceled") return false;
  if (!codingSessionFinished(task)) return false;
  return descendantsOf(task, related).every((child) => {
    const childStatus = normalizeStatus(child.status);
    return (childStatus === "done" || childStatus === "canceled") && codingSessionFinished(child);
  });
}

/**
 * Map a stored task onto the four Tasks-list states.
 * PR open/merged/closed never become list states. A task is Done only when
 * its own status is done or canceled and every subtask and coding session
 * is finished. Not-yet-started tasks count as In progress.
 */
export function taskListState(
  task: TaskListStateInput,
  related: TaskListStateInput[] = [],
): TaskListState {
  const status = normalizeStatus(task.status);
  if (status === "failed" || status === "needs_you") return "needs_you";
  if (status === "ready_for_review") return "ready_for_review";
  if ((status === "done" || status === "canceled") && workFinished(task, related)) {
    return "done";
  }
  return "in_progress";
}

export function compareTaskListState(
  a: TaskListStateInput & { createdAt?: Date | string | null; listState?: TaskListState },
  b: TaskListStateInput & { createdAt?: Date | string | null; listState?: TaskListState },
): number {
  const aState = a.listState ?? taskListState(a);
  const bState = b.listState ?? taskListState(b);
  const rank = TASK_LIST_STATE_RANK[aState] - TASK_LIST_STATE_RANK[bState];
  if (rank !== 0) return rank;
  const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  return aTime - bTime;
}
