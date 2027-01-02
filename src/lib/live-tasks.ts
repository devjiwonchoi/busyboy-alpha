import type { TaskPriority } from "@/lib/task-model";

export type LiveTask = {
  id: string;
  refNumber: number;
  intention: string;
  endState: string;
  status: string;
  priority: string;
  steps: string[];
  currentStep: number;
  result?: string | null;
  parentTaskId?: string | null;
  tokensUsed?: number;
  costUsd?: number;
  editRequested?: boolean;
};

export type LiveTaskEvent = {
  taskId?: string | null;
  type?: string | null;
  payload?: Record<string, unknown> | null;
};

export type ConfirmationLike = {
  kind: string;
  taskId?: string | null;
  content: string;
  payload?: Record<string, unknown> | null;
};

const EVENT_STATUS: Record<
  string,
  { status: string; editRequested?: boolean }
> = {
  created: { status: "needs_you", editRequested: false },
  revised: { status: "needs_you", editRequested: false },
  approved: { status: "in_progress", editRequested: false },
  started: { status: "in_progress", editRequested: false },
  retried: { status: "in_progress", editRequested: false },
  unblocked: { status: "in_progress", editRequested: false },
  completed: { status: "done", editRequested: false },
  ready_for_review: { status: "ready_for_review", editRequested: false },
  held: { status: "todo", editRequested: false },
  failed: { status: "failed", editRequested: false },
  incomplete: { status: "failed", editRequested: false },
  stalled: { status: "in_progress", editRequested: false },
  recovery_attempt: { status: "in_progress", editRequested: false },
  recovery_exhausted: { status: "needs_you", editRequested: false },
  edit_requested: { status: "needs_you", editRequested: true },
};

export function mergeTask<T extends { id: string }>(tasks: T[], next: T): T[] {
  const index = tasks.findIndex((task) => task.id === next.id);
  if (index === -1) return [...tasks, next];
  return tasks.map((task) => (task.id === next.id ? { ...task, ...next } : task));
}

export function taskFromConfirmation(
  message: ConfirmationLike,
): LiveTask | null {
  if (message.kind !== "confirmation" || !message.taskId) return null;
  const payload = message.payload ?? {};
  const steps = Array.isArray(payload.steps)
    ? payload.steps.filter((step): step is string => typeof step === "string")
    : [];
  const refNumber =
    typeof payload.refNumber === "number" && Number.isFinite(payload.refNumber)
      ? payload.refNumber
      : 0;
  const priority =
    typeof payload.priority === "string" ? payload.priority : "medium";
  return {
    id: message.taskId,
    refNumber,
    intention:
      typeof payload.intention === "string" && payload.intention.trim()
        ? payload.intention
        : message.content,
    endState:
      typeof payload.end_state === "string" && payload.end_state.trim()
        ? payload.end_state
        : message.content,
    status: "needs_you",
    priority: priority as TaskPriority,
    steps,
    currentStep: 0,
    editRequested: false,
  };
}

export function applyTaskEvent<T extends LiveTask>(
  tasks: T[],
  event: LiveTaskEvent,
): T[] {
  const taskId = event.taskId?.trim();
  if (!taskId) return tasks;
  const type = event.type ?? "";
  const payload = event.payload ?? {};
  const mapped = EVENT_STATUS[type];
  const payloadStatus =
    (type === "updated" || type === "loop") && typeof payload.status === "string"
      ? payload.status
      : null;
  if (!mapped && !payloadStatus) return tasks;

  return tasks.map((task) => {
    if (task.id !== taskId) return task;
    return {
      ...task,
      status: payloadStatus ?? mapped?.status ?? task.status,
      editRequested:
        mapped?.editRequested !== undefined
          ? mapped.editRequested
          : task.editRequested,
      ...(typeof payload.priority === "string"
        ? { priority: payload.priority }
        : {}),
      ...(typeof payload.currentStep === "number" &&
      Number.isFinite(payload.currentStep)
        ? { currentStep: payload.currentStep }
        : {}),
      ...(Array.isArray(payload.steps)
        ? {
            steps: payload.steps.filter(
              (step): step is string => typeof step === "string",
            ),
          }
        : {}),
      ...(payload.parentTaskId !== undefined
        ? {
            parentTaskId:
              typeof payload.parentTaskId === "string"
                ? payload.parentTaskId
                : null,
          }
        : {}),
    };
  });
}
