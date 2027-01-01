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

export function isOpenConfirmationDecision(input: {
  kind: string;
  payload?: Record<string, unknown> | null;
  taskId?: string | null;
  task?: {
    status: string;
    editRequested?: boolean;
  } | null;
  planStatus?: string | null;
}): boolean {
  if (input.kind !== "confirmation") return false;
  if (input.payload?.superseded === true || input.payload?.skipped === true) {
    return false;
  }
  if (
    input.task &&
    (input.task.status === "canceled" ||
      input.task.status === "done" ||
      input.task.status === "deleted")
  ) {
    return false;
  }
  if (isConfirmationDecision(input.payload?.decision)) return false;
  const planId =
    typeof input.payload?.projectPlanId === "string"
      ? input.payload.projectPlanId
      : null;
  if (planId) {
    if (input.payload?.status === "held" || input.payload?.status === "approved") {
      return false;
    }
    return !input.planStatus || input.planStatus === "needs_you";
  }
  if (typeof input.payload?.connectorActionId === "string") {
    return (
      input.payload?.status !== "held" &&
      input.payload?.status !== "approved" &&
      input.payload?.decision !== "edit"
    );
  }
  if (typeof input.payload?.irreversibleAction === "string") {
    return true;
  }
  if (
    input.payload?.recoveryExhausted === true ||
    input.payload?.recoveryState === "exhausted" ||
    (input.payload?.needsYouAction &&
      typeof input.payload.needsYouAction === "object")
  ) {
    if (!input.taskId) return true;
    if (!input.task) return false;
    if (input.task.status === "canceled" || input.task.status === "done") return false;
    return input.task.status === "needs_you" && !input.task.editRequested;
  }
  if (!input.taskId) return true;
  if (!input.task) return false;
  if (input.task.status === "canceled" || input.task.status === "done") return false;
  return input.task.status === "needs_you" && !input.task.editRequested;
}

export function canRetryTask(task: {
  status: string;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
  stalled?: boolean;
  needsYouAction?: {
    kind?: string | null;
    payload?: Record<string, unknown> | null;
  } | null;
}): boolean {
  if (task.editRequested) return false;
  if (task.status !== "needs_you") return false;
  if (task.needsYouAction?.kind) {
    return (
      task.needsYouAction.kind === "custom" &&
      task.needsYouAction.payload?.retry === true
    );
  }
  return Boolean(task.result?.trim()) || (task.currentStep ?? 0) > 0;
}
