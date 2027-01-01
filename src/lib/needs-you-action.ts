import type {
  NeedsYouAction,
  NeedsYouActionKind,
  NeedsYouAttempt,
} from "./db/schema";

export type { NeedsYouAction, NeedsYouActionKind, NeedsYouAttempt };

export const NEEDS_YOU_ACTION_KINDS = [
  "reconnect_github",
  "add_env_var",
  "switch_runner",
  "approve_scope",
  "custom",
] as const;

const ENV_VAR_PATTERN =
  /\b([A-Z][A-Z0-9_]{2,})\b(?:\s+(?:is|was))?\s+(?:missing|not set|undefined|required)/;

export function isNeedsYouActionKind(value: unknown): value is NeedsYouActionKind {
  return (
    typeof value === "string" &&
    (NEEDS_YOU_ACTION_KINDS as readonly string[]).includes(value)
  );
}

export function heuristicNeedsYouAction(input: {
  error: string;
  intention?: string;
  attempts?: NeedsYouAttempt[];
}): NeedsYouAction {
  const error = input.error.trim() || "The task could not be finished.";
  const lower = error.toLowerCase();
  const attempts = input.attempts ?? [];

  if (
    /github/.test(lower) &&
    /(auth|credential|401|403|permission|token|reconnect|write access)/.test(lower)
  ) {
    return {
      label: "Reconnect GitHub",
      kind: "reconnect_github",
      payload: { href: "/settings" },
      reason: "GitHub rejected the current credentials.",
      attempts,
    };
  }

  const envMatch = error.match(ENV_VAR_PATTERN);
  if (envMatch?.[1] || /missing env|environment variable/.test(lower)) {
    const name = envMatch?.[1] ?? "the missing variable";
    return {
      label: `Add the missing env var ${name}`,
      kind: "add_env_var",
      payload: { name },
      reason: `${name} is missing, so the run cannot continue.`,
      attempts,
    };
  }

  if (/runner|local runner|subscription limit|sandbox/.test(lower)) {
    return {
      label: "Switch runner",
      kind: "switch_runner",
      payload: { runner: "cloud" },
      reason: "The current runner could not finish this run.",
      attempts,
    };
  }

  if (/codex|cli/.test(lower) || (/model/.test(lower) && /unavailable|not found|unsupported/.test(lower))) {
    return {
      label: "Continue with Codex instead",
      kind: "custom",
      payload: { model: "codex" },
      reason: "The current worker model could not finish this run.",
      attempts,
    };
  }

  if (/timeout|temporar|econnreset|network/.test(lower)) {
    return {
      label: "Retry after the outage",
      kind: "custom",
      payload: { retry: true, transient: true },
      reason: "The last failure looks temporary, so a later retry can help.",
      attempts,
    };
  }

  return {
    label: "Approve a smaller scope",
    kind: "approve_scope",
    payload: {},
    reason: /scope|too large|end state/.test(lower)
      ? "The current scope is larger than this run could finish."
      : "Automatic recovery ran out of attempts for this failure.",
    attempts,
  };
}

const ENV_NAME = /^[A-Z][A-Z0-9_]{1,64}$/;
const MODEL_ID = /^[a-z0-9][a-z0-9._:/-]{0,119}$/i;

export function sanitizeNeedsYouPayload(
  kind: NeedsYouActionKind,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  if (kind === "reconnect_github") return { href: "/settings" };
  if (kind === "add_env_var") {
    return typeof payload.name === "string" && ENV_NAME.test(payload.name)
      ? { name: payload.name }
      : {};
  }
  if (kind === "switch_runner") {
    return {
      runner: payload.runner === "local" || payload.runner === "cloud" ? payload.runner : "cloud",
    };
  }
  if (kind === "approve_scope") return {};
  const next: Record<string, unknown> = {};
  if (payload.retry === true) next.retry = true;
  if (payload.transient === true) next.transient = true;
  if (payload.runner === "local" || payload.runner === "cloud") next.runner = payload.runner;
  if (typeof payload.model === "string" && MODEL_ID.test(payload.model.trim())) {
    next.model = payload.model.trim();
  }
  return next;
}

export function parseNeedsYouAction(value: unknown): NeedsYouAction | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.label !== "string" || !row.label.trim()) return null;
  if (!isNeedsYouActionKind(row.kind)) return null;
  if (typeof row.reason !== "string" || !row.reason.trim()) return null;
  const rawPayload =
    row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};
  const payload = sanitizeNeedsYouPayload(row.kind, rawPayload);
  const attempts = Array.isArray(row.attempts)
    ? row.attempts.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const attempt = item as Record<string, unknown>;
        if (
          typeof attempt.what !== "string" ||
          typeof attempt.outcome !== "string" ||
          typeof attempt.at !== "string"
        ) {
          return [];
        }
        return [{ what: attempt.what, outcome: attempt.outcome, at: attempt.at }];
      })
    : [];
  return {
    label: row.label.trim(),
    kind: row.kind,
    payload,
    reason: row.reason.trim(),
    attempts,
  };
}

export function recoveringState(task: {
  status?: string | null;
  recoveryActive?: boolean | null;
  recoveryAttempt?: number | null;
  recoveryStrategy?: string | null;
}): { attempt: number; description: string } | null {
  if (!task.recoveryActive || task.status !== "in_progress") return null;
  const attempt = task.recoveryAttempt ?? 0;
  if (attempt <= 0) return null;
  return {
    attempt,
    description: recoveryDescription(task.recoveryStrategy),
  };
}

export function recoveryDescription(strategy: string | null | undefined): string {
  switch (strategy) {
    case "resume_checkpoint":
      return "Resuming from the last checkpoint.";
    case "fresh_sandbox":
      return "Starting a fresh sandbox.";
    case "switch_runner":
      return "Switching runner.";
    case "switch_model":
      return "Switching the worker model.";
    case "replan_step":
      return "Replanning the failing step.";
    case "retry":
      return "Retrying the same approach.";
    default:
      return "Recovering the stalled run.";
  }
}
