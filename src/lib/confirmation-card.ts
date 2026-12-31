export type ConfirmationDecision = "approve" | "edit" | "hold";

export function isConfirmationDecision(
  value: unknown,
): value is ConfirmationDecision {
  return value === "approve" || value === "edit" || value === "hold";
}

export function confirmationDecision(input: {
  payloadDecision?: unknown;
  localDecision?: ConfirmationDecision | null;
  task?: {
    status: string;
    editRequested?: boolean;
  } | null;
}): ConfirmationDecision | null {
  if (isConfirmationDecision(input.payloadDecision)) return input.payloadDecision;
  if (isConfirmationDecision(input.localDecision)) return input.localDecision;
  const task = input.task;
  if (!task) return null;
  if (
    task.status === "in_progress" ||
    task.status === "ready_for_review" ||
    task.status === "done"
  ) {
    return "approve";
  }
  if (task.status === "todo") return "hold";
  if (task.editRequested) return "edit";
  return null;
}

export function shouldShowConfirmationActions(input: {
  isLatest: boolean;
  tasksReady: boolean;
  pendingDecision: ConfirmationDecision | null;
  decision: ConfirmationDecision | null;
  task?: {
    status: string;
    editRequested?: boolean;
  } | null;
}): boolean {
  if (!input.isLatest || !input.tasksReady || input.pendingDecision) return false;
  if (input.decision) return false;
  return Boolean(
    input.task && input.task.status === "needs_you" && !input.task.editRequested,
  );
}

export function canRetryTask(task: {
  status: string;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
}): boolean {
  if (task.status !== "needs_you" || task.editRequested) return false;
  return Boolean(task.result?.trim()) || (task.currentStep ?? 0) > 0;
}
