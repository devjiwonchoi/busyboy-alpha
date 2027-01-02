import { normalizeStatus, TASK_STATUSES } from "@/lib/task-model";
import {
  codingSessionsFinished,
  type TaskCodingSession,
} from "@/lib/task-coding-sessions";

export const TASK_LIST_STATES = [
  "needs_you",
  "in_progress",
  "ready_for_review",
  "todo",
  "done",
  "canceled",
] as const;

export type TaskListState = (typeof TASK_LIST_STATES)[number];

export const TASK_LIST_STATE_LABELS: Record<TaskListState, string> = {
  needs_you: "Needs you",
  in_progress: "In progress",
  ready_for_review: "Ready for review",
  todo: "Todo",
  done: "Done",
  canceled: "Done · Canceled",
};

export const TASK_LIST_STATE_RANK: Record<TaskListState, number> = {
  needs_you: 0,
  in_progress: 1,
  ready_for_review: 2,
  todo: 3,
  done: 4,
  canceled: 5,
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

export type TaskListStepInput = {
  status: string;
};

export type TaskListStateInput = {
  id?: string;
  parentTaskId?: string | null;
  status: string;
  prState?: string | null;
  prUrl?: string | null;
  codingSessions?: TaskCodingSession[] | null;
  steps?: string[] | null;
  currentStep?: number | null;
  stepProgress?: TaskListStepInput[] | null;
};

export function isDoneListState(state: TaskListState): boolean {
  return state === "done" || state === "canceled";
}

function stepFinished(status: string): boolean {
  const normalized = status.trim();
  return normalized === "done" || normalized === "canceled" || normalized === "complete";
}

function subtasksFinished(task: TaskListStateInput): boolean {
  if (normalizeStatus(task.status) === "canceled") return true;
  if (task.stepProgress && task.stepProgress.length > 0) {
    return task.stepProgress.every((step) => stepFinished(step.status));
  }
  if (task.steps && task.steps.length > 0) {
    const current = task.currentStep ?? 0;
    return normalizeStatus(task.status) === "done" && current >= task.steps.length;
  }
  return true;
}

function codingSessionFinished(task: TaskListStateInput): boolean {
  return codingSessionsFinished(task);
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
  if (!subtasksFinished(task) || !codingSessionFinished(task)) return false;
  return descendantsOf(task, related).every((child) => {
    const childStatus = normalizeStatus(child.status);
    if (childStatus === "canceled") return true;
    return childStatus === "done" && subtasksFinished(child) && codingSessionFinished(child);
  });
}

/**
 * Map a stored task onto the Tasks-list states from the approved prototype.
 * A done task stays In progress until every subtask and coding session is
 * finished. Canceled is a Done-group variant. Not-yet-started tasks are Todo.
 */
export function taskListState(
  task: TaskListStateInput,
  related: TaskListStateInput[] = [],
): TaskListState {
  const status = normalizeStatus(task.status);
  if (status === "failed" || status === "needs_you") return "needs_you";
  if (status === "ready_for_review") return "ready_for_review";
  if (status === "canceled") return "canceled";
  if (status === "done") return workFinished(task, related) ? "done" : "in_progress";
  if (status === "todo") return "todo";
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
