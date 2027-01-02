import { canRetryTask } from "@/lib/confirmation-card";
import { normalizeStatus } from "@/lib/task-model";
import {
  deriveNeedsYouAction,
  isGithubConnectWait,
  splitEndStateChecks,
} from "@/lib/task-progress-model";

export type TaskContractStep = {
  id: string;
  sortOrder: number;
  title: string;
  status: string;
  recoveryNote?: string | null;
};

export type TaskContractCheck = {
  id: string;
  sortOrder: number;
  criterion: string;
  status: string;
  checker: string;
  howChecked?: string | null;
};

export type TaskContractSource = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  steps: string[];
  currentStep: number;
  editRequested?: boolean;
  stalled?: boolean;
  result?: string | null;
  loopError?: string | null;
  prUrl?: string | null;
  repoFullName?: string | null;
  recovering?: { attempt: number; description: string } | null;
  needsYouAction?: unknown;
  stepProgress?: TaskContractStep[];
  checks?: TaskContractCheck[];
};

function actionRecord(value: unknown): {
  stored?: boolean;
  kind?: string;
  type?: string;
} | null {
  if (!value || typeof value !== "object") return null;
  return value as { stored?: boolean; kind?: string; type?: string };
}

function resolvedAction(task: TaskContractSource) {
  return (
    actionRecord(task.needsYouAction) ??
    deriveNeedsYouAction({
      status: task.status,
      editRequested: task.editRequested,
      result: task.result,
      currentStep: task.currentStep,
      loopError: task.loopError,
      prUrl: task.prUrl,
      stalled: task.stalled,
      recovering: task.recovering,
      needsYouAction: task.needsYouAction as never,
      repoFullName: task.repoFullName,
      checks: task.checks,
    })
  );
}

export function taskContractFailed(task: TaskContractSource): boolean {
  const status = normalizeStatus(task.status);
  if (isGithubConnectWait(task)) return false;
  const action = actionRecord(resolvedAction(task));
  const storedAction = Boolean(action?.stored || action?.kind);
  return (
    status === "failed" ||
    storedAction ||
    (status === "needs_you" && canRetryTask(task as never)) ||
    action?.type === "retry" ||
    action?.type === "reconnect_github"
  );
}

function cancelUnfinishedSteps(task: TaskContractSource, steps: TaskContractStep[]): TaskContractStep[] {
  if (normalizeStatus(task.status) !== "canceled") return steps;
  return steps.map((step) =>
    step.status === "done" || step.status === "canceled" ? step : { ...step, status: "canceled" },
  );
}

export function taskContractSteps(task: TaskContractSource): TaskContractStep[] {
  if (task.stepProgress && task.stepProgress.length > 0) {
    return cancelUnfinishedSteps(task, task.stepProgress);
  }
  const status = normalizeStatus(task.status);
  const failed = taskContractFailed(task);
  const stalled = Boolean(task.stalled) && !failed && status === "in_progress";
  return cancelUnfinishedSteps(
    task,
    task.steps.map((title, index) => ({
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
    })),
  );
}

export function taskContractChecks(task: TaskContractSource): TaskContractCheck[] {
  if (task.checks && task.checks.length > 0) return task.checks;
  const status = normalizeStatus(task.status);
  const criteria = splitEndStateChecks(task.endState);
  return criteria.map((criterion, index) => ({
    id: `${task.id}-check-${index}`,
    sortOrder: index,
    criterion,
    status: status === "done" ? "pass" : "pending",
    checker: "auto",
  }));
}

export function taskContractShowAlign(task: TaskContractSource): boolean {
  const status = normalizeStatus(task.status);
  const action = actionRecord(task.needsYouAction);
  const storedAction = Boolean(action?.stored || action?.kind);
  return (
    status === "needs_you" &&
    !task.editRequested &&
    !canRetryTask(task as never) &&
    !storedAction
  );
}
