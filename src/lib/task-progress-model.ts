import { canRetryTask } from "@/lib/confirmation-card";
import { USER_LOOP_STAGES, userLoopStage } from "@/lib/loop-model";
import {
  heuristicNeedsYouAction,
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
  /\b(easy to follow|look and feel|readable|read clearly|wording|tone|human|manual)\b/i;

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
  if (normalized === "done") return USER_LOOP_STAGES.indexOf("retro");
  if (normalized === "ready_for_review") return USER_LOOP_STAGES.indexOf("ship");
  return USER_LOOP_STAGES.indexOf(userLoopStage(phase));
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
  const storedReason = `${stored?.reason ?? ""} ${task.loopError ?? ""} ${task.result ?? ""}`;
  const ignoredReconnect =
    stored?.type === "reconnect_github" &&
    !task.repoFullName?.trim() &&
    !/connect github to run this repository task/i.test(storedReason);
  const storedRetry = stored?.type === "retry" || /^retry\b/i.test(stored?.label ?? "");
  if (stored && !ignoredReconnect && !storedRetry) {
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
    const error = `${task.loopError ?? ""} ${task.result ?? ""}`;
    const githubAction = structuredGithubNeedsYouAction({
      error,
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
    const best = heuristicNeedsYouAction({
      error: error.trim() || "The task could not be finished.",
      repoFullName: task.repoFullName,
      githubConnected: task.githubConnected,
    });
    if (/^retry\b/i.test(best.label)) {
      return {
        label: "Continue this task",
        type: best.kind,
        payload: best.payload,
        reason: best.reason,
        attempts: best.attempts,
      };
    }
    return {
      label: best.label,
      type: best.kind,
      payload: best.payload,
      reason: best.reason,
      attempts: best.attempts,
    };
  }
  return null;
}

function apiNeedsYouAction(value: unknown): NeedsYouAction | null {
  if (!value || typeof value !== "object") return null;
  const row = value as NeedsYouAction & { kind?: string };
  if (typeof row.label !== "string" || !row.label.trim()) return null;
  if (typeof row.type !== "string" || !row.type.trim()) return null;
  return {
    label: row.label,
    type: row.type,
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    reason: row.reason,
    attempts: row.attempts,
    stored: row.stored,
  };
}

export function detailNeedsYouAction(
  task: Parameters<typeof deriveNeedsYouAction>[0],
): NeedsYouAction | null {
  const action = apiNeedsYouAction(task.needsYouAction) ?? deriveNeedsYouAction(task);
  if (!action) return null;
  if (action.type === "reconnect_github") {
    return { ...action, payload: { ...action.payload, href: "/api/github/install" } };
  }
  if (action.type !== "retry" && !/^retry\b/i.test(action.label)) return action;
  return deriveNeedsYouAction({ ...task, needsYouAction: null });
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
