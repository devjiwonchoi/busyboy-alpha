import { canRetryTask } from "@/lib/confirmation-card";
import { normalizeLoopPhase } from "@/lib/loop-model";
import { parseNeedsYouAction } from "@/lib/needs-you-action";
import { normalizeStatus } from "@/lib/task-model";
import type { NeedsYouAction as StoredNeedsYouAction } from "@/lib/db/schema";

export type NeedsYouAction = {
  label: string;
  type: string;
  payload: Record<string, unknown>;
  reason?: string;
  attempts?: Array<{ what: string; outcome: string; at: string }>;
  stored?: boolean;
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
  if (loop === "intention" || loop === "research" || loop === "plan" || loop === "align") {
    return 0;
  }
  if (loop === "execute" || loop === "review" || loop === "iterate" || loop === "push") {
    return 1;
  }
  if (loop === "moniterate") return 2;
  if (loop === "ready_for_review") return 3;
  return 4;
}

function githubAccessFailure(text: string): boolean {
  return /github/i.test(text) && /(expired|reconnect|access|token|401|403)/i.test(text);
}

export function uiActionFromStored(value: unknown): NeedsYouAction | null {
  const stored = parseNeedsYouAction(value);
  if (!stored) return null;
  return {
    label: stored.label,
    type: stored.kind,
    payload: stored.payload,
    reason: stored.reason,
    attempts: stored.attempts,
    stored: true,
  };
}

export function deriveNeedsYouAction(task: {
  status: string;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
  loopError?: string | null;
  prUrl?: string | null;
  stalled?: boolean;
  recovering?: { attempt: number; description: string } | null;
  needsYouAction?: StoredNeedsYouAction | NeedsYouAction | null;
  checks?: Array<{ id: string; criterion: string; status: string; checker: string }>;
}): NeedsYouAction | null {
  const stored = uiActionFromStored(task.needsYouAction);
  if (stored) return stored;
  const status = normalizeStatus(task.status);
  if (task.recovering) return null;
  if (task.stalled && status === "in_progress") return null;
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
  if (pendingHuman && status === "in_progress") {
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
  if (
    (status === "needs_you" && canRetryTask(task)) ||
    status === "failed" ||
    task.stalled
  ) {
    if (githubAccessFailure(failureText)) {
      return {
        label: "Reconnect GitHub",
        type: "reconnect_github",
        payload: { href: "/settings" },
      };
    }
    return { label: "Retry", type: "retry", payload: {} };
  }
  return null;
}
