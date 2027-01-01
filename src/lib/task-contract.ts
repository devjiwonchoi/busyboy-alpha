export type ContractMark = "pending" | "running" | "complete";

export type TaskContractModel = {
  intention: string;
  endState: string;
  steps: string[];
  currentStep: number;
  status: string;
};

export function contractEndStateLines(endState: string): string[] {
  const lines = endState
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 0) return lines;
  const trimmed = endState.trim();
  return trimmed ? [trimmed] : [];
}

export function contractSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.filter((step): step is string => typeof step === "string" && step.trim().length > 0);
}

export function endStateMark(status: string): ContractMark {
  if (status === "done" || status === "ready_for_review") return "complete";
  return "pending";
}

export function stepMark(
  index: number,
  currentStep: number,
  status: string,
  stepCount: number,
): ContractMark {
  if (status === "done" || status === "ready_for_review") return "complete";
  if (index < currentStep) return "complete";
  if (
    status === "in_progress" &&
    index === currentStep &&
    currentStep < stepCount
  ) {
    return "running";
  }
  return "pending";
}

export function contractFromTask(
  task: Partial<TaskContractModel> | null | undefined,
  fallback: TaskContractModel,
): TaskContractModel {
  const intention = task?.intention?.trim() ? task.intention : fallback.intention;
  const endState = task?.endState?.trim() ? task.endState : fallback.endState;
  const steps = task?.steps?.length ? task.steps : fallback.steps;
  return {
    intention,
    endState,
    steps,
    currentStep:
      typeof task?.currentStep === "number" ? task.currentStep : fallback.currentStep,
    status: task?.status?.trim() ? task.status : fallback.status,
  };
}
