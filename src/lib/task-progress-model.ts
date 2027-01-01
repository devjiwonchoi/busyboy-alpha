import { canRetryTask } from "@/lib/confirmation-card";
import { normalizeLoopPhase } from "@/lib/loop-model";
import { normalizeStatus } from "@/lib/task-model";

export type NeedsYouAction = {
  label: string;
  type: string;
  payload: Record<string, unknown>;
};

export type TaskCheckChecker = "auto" | "human";

const HUMAN_CHECK =
  /\b(easy to follow|look and feel|readable|wording|tone|human|manual)\b/i;

export function splitEndStateChecks(endState: string): string[] {
  const lines = endState
    .split(/\n+/)
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  const sentences = endState
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter(Boolean);
  return sentences.length > 0 ? sentences : [endState.trim() || "End state"];
}

export function checkerForCriterion(criterion: string): TaskCheckChecker {
  return HUMAN_CHECK.test(criterion) ? "human" : "auto";
}

export function loopStepperIndex(phase: string | null | undefined, status: string): number {
  const normalized = normalizeStatus(status);
  if (normalized === "done") return 4;
  if (normalized === "ready_for_review") return 3;
  const loop = normalizeLoopPhase(phase) ?? "align";
  if (loop === "align") return 0;
  if (loop === "implement" || loop === "self_review" || loop === "publish") return 1;
  if (loop === "monitor" || loop === "fix_ci") return 2;
  if (loop === "ready_for_review") return 3;
  return 4;
}

function githubAccessFailure(text: string): boolean {
  return /github/i.test(text) && /(expired|reconnect|access|token|401|403)/i.test(text);
}

export function deriveNeedsYouAction(task: {
  status: string;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
  loopError?: string | null;
  prUrl?: string | null;
  stalled?: boolean;
  recoveryState?: string | null;
  needsYouAction?: NeedsYouAction | null;
  checks?: Array<{ id: string; criterion: string; status: string; checker: string }>;
}): NeedsYouAction | null {
  const stored = task.needsYouAction;
  const derivedTypes = new Set([
    "review_pr",
    "verify_check",
    "answer",
    "approve",
    "retry",
  ]);
  if (stored?.label && stored.type && !derivedTypes.has(stored.type)) {
    return stored;
  }
  const status = normalizeStatus(task.status);
  if (task.recoveryState === "recovering") return null;
  if (task.stalled && status === "in_progress") return stored?.label ? stored : null;
  if (status === "ready_for_review") {
    return {
      label: "Review PR",
      type: "review_pr",
      payload: { prUrl: task.prUrl ?? null },
    };
  }
  const pendingHuman = task.checks?.find(
    (check) => check.checker === "human" && check.status === "pending",
  );
  if (
    pendingHuman &&
    status === "in_progress"
  ) {
    const short = pendingHuman.criterion.replace(/^it should\s+/i, "").replace(/\.$/, "");
    return {
      label: `Verify: ${short.charAt(0).toUpperCase()}${short.slice(1)}`,
      type: "verify_check",
      payload: { checkId: pendingHuman.id },
    };
  }
  if (status === "needs_you" && task.editRequested) {
    return { label: "Answer", type: "answer", payload: {} };
  }
  if (status === "needs_you" && !canRetryTask(task)) {
    return { label: "Approve", type: "approve", payload: {} };
  }
  const failureText = `${task.loopError ?? ""} ${task.result ?? ""}`;
  if ((status === "needs_you" && canRetryTask(task)) || task.status === "failed" || task.stalled) {
    if (githubAccessFailure(failureText)) {
      return {
        label: "Reconnect GitHub",
        type: "reconnect_github",
        payload: {},
      };
    }
    return { label: "Retry", type: "retry", payload: {} };
  }
  return null;
}
