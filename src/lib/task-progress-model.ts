import { canRetryTask } from "@/lib/confirmation-card";
import { normalizeLoopPhase } from "@/lib/loop-model";
import {
  parseNeedsYouAction,
  structuredGithubNeedsYouAction,
} from "@/lib/needs-you-action";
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
  repoFullName?: string | null;
  checks?: Array<{ id: string; criterion: string; status: string; checker: string }>;
  githubConnected?: boolean;
}): NeedsYouAction | null {
  const stored = uiActionFromStored(task.needsYouAction);
  const ignoredReconnect =
    stored?.type === "reconnect_github" && !task.repoFullName?.trim();
  if (stored && !ignoredReconnect) {
    if (
      stored.type === "reconnect_github" &&
      typeof task.githubConnected === "boolean"
    ) {
      if (stored.label === "Restore GitHub read access" && task.githubConnected) {
        return stored;
      }
      return {
        ...stored,
        label: task.githubConnected ? "Reconnect GitHub" : "Connect GitHub",
      };
    }
    return stored;
  }
  const status = normalizeStatus(task.status);
  const retryTask = ignoredReconnect ? { ...task, needsYouAction: null } : task;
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
  if (status === "needs_you" && !canRetryTask(retryTask)) {
    return { label: "Approve", type: "approve", payload: {} };
  }
  if (
    (status === "needs_you" && canRetryTask(retryTask)) ||
    status === "failed" ||
    task.stalled
  ) {
    const githubAction = structuredGithubNeedsYouAction({
      error: `${task.loopError ?? ""} ${task.result ?? ""}`,
      repoFullName: task.repoFullName,
      githubConnected: task.githubConnected,
    });
    if (githubAction) {
      return {
        label: githubAction.label,
        type: githubAction.kind,
        payload: githubAction.payload,
        reason: githubAction.reason,
        attempts: githubAction.attempts,
      };
    }
    return { label: "Retry", type: "retry", payload: {} };
  }
  return null;
}

export function isGithubConnectWait(task: {
  status: string;
  needsYouAction?: unknown;
}): boolean {
  if (normalizeStatus(task.status) !== "needs_you") return false;
  const stored = parseNeedsYouAction(task.needsYouAction);
  const ui = task.needsYouAction && typeof task.needsYouAction === "object"
    ? (task.needsYouAction as { type?: string; label?: string; reason?: string; attempts?: unknown[] })
    : null;
  const kind = stored?.kind ?? ui?.type;
  if (kind !== "reconnect_github") return false;
  const attempts = stored?.attempts ?? ui?.attempts ?? [];
  if (attempts.length > 0) return false;
  const text = `${stored?.label ?? ui?.label ?? ""} ${stored?.reason ?? ui?.reason ?? ""}`;
  return /connect github/i.test(text);
}
