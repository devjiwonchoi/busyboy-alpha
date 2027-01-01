import { canRetryTask } from "@/lib/confirmation-card";
import {
  deriveNeedsYouAction,
  type NeedsYouAction,
} from "@/lib/task-progress-model";
import { normalizeStatus } from "@/lib/task-model";

export type TaskStepProgress = {
  id: string;
  sortOrder: number;
  title: string;
  status: string;
  recoveryNote?: string | null;
};

export type TaskCheckProgress = {
  id: string;
  sortOrder: number;
  criterion: string;
  status: string;
  checker: string;
  howChecked?: string | null;
};

export type TaskContractTask = {
  id: string;
  refNumber: number;
  intention: string;
  endState: string;
  status: string;
  steps: string[];
  currentStep: number;
  result?: string | null;
  editRequested?: boolean;
  loopPhase?: string | null;
  loopError?: string | null;
  stalled?: boolean;
  updatedAt?: string | Date | null;
  recovering?: { attempt: number; description: string } | null;
  needsYouAction?: NeedsYouAction | null;
  stepProgress?: TaskStepProgress[];
  checks?: TaskCheckProgress[];
};

export function taskContractFailed(task: TaskContractTask): boolean {
  const status = normalizeStatus(task.status);
  const action = task.needsYouAction ?? deriveNeedsYouAction(task);
  const storedAction = Boolean(
    action?.stored || (action as { kind?: string } | null)?.kind,
  );
  return (
    status === "failed" ||
    storedAction ||
    (status === "needs_you" && canRetryTask(task)) ||
    action?.type === "retry" ||
    action?.type === "reconnect_github"
  );
}

export function taskContractShowAlign(task: TaskContractTask): boolean {
  const status = normalizeStatus(task.status);
  const action = task.needsYouAction ?? deriveNeedsYouAction(task);
  const storedAction = Boolean(
    action?.stored || (action as { kind?: string } | null)?.kind,
  );
  return (
    status === "needs_you" &&
    !task.editRequested &&
    !canRetryTask(task) &&
    !storedAction
  );
}

export function taskContractSteps(task: TaskContractTask): TaskStepProgress[] {
  if (task.stepProgress && task.stepProgress.length > 0) return task.stepProgress;
  const status = normalizeStatus(task.status);
  const failed = taskContractFailed(task);
  const stalled = Boolean(task.stalled) && !failed && status === "in_progress";
  return task.steps.map((title, index) => ({
    id: `${task.id}-step-${index}`,
    sortOrder: index,
    title,
    status:
      status === "done" || index < task.currentStep
        ? "done"
        : failed && index === task.currentStep
          ? "failed"
          : index === task.currentStep && status === "in_progress"
            ? stalled
              ? "stalled"
              : "running"
            : "pending",
    recoveryNote: null,
  }));
}

export function taskContractChecks(task: TaskContractTask): TaskCheckProgress[] {
  if (task.checks && task.checks.length > 0) return task.checks;
  const status = normalizeStatus(task.status);
  const failed = taskContractFailed(task);
  return [
    {
      id: `${task.id}-check-0`,
      sortOrder: 0,
      criterion: task.endState,
      status:
        status === "done" || status === "ready_for_review"
          ? "pass"
          : failed
            ? "fail"
            : "pending",
      checker: "auto",
    },
  ];
}

export function taskContractCheckTappable(
  task: TaskContractTask,
  check: TaskCheckProgress,
): boolean {
  return (
    !taskContractShowAlign(task) &&
    (check.status !== "pending" || check.checker === "human")
  );
}

export function taskContractHref(
  task: { id: string; refNumber: number },
  suffix = "",
): string {
  return `/tasks/${task.refNumber}${suffix}`;
}
