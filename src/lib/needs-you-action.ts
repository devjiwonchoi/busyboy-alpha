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
  "add_gateway_key",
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

const GENERIC_EXHAUSTION_REASON =
  /automatic recovery ran out of attempts|could not be finished|recovery exhausted/i;

export function isGenericNeedsYouReason(reason: string): boolean {
  return GENERIC_EXHAUSTION_REASON.test(reason.trim());
}

function closedPullRequestNumber(text: string): string | null {
  const match = text.match(/\b(?:PR|pull request)\s*#(\d+)\b/i);
  return match?.[1] ?? null;
}

function remainingWorkHint(intention?: string): string {
  const text = intention?.trim() ?? "";
  if (/readme/i.test(text)) return "the README section";
  if (text) {
    const clipped = text.replace(/\s+/g, " ").slice(0, 80);
    return clipped;
  }
  return "the remaining work";
}

export function structuredGithubNeedsYouAction(input: {
  error: string;
  repoFullName?: string | null;
  attempts?: NeedsYouAttempt[];
  githubConnected?: boolean;
}): NeedsYouAction | null {
  const lower = input.error.toLowerCase();
  const attempts = input.attempts ?? [];
  const connected = input.githubConnected === true;
  const connectRequired = /connect github to run this repository task/.test(lower);
  if (!input.repoFullName?.trim() && !connectRequired) return null;
  if (/could not resolve github\.com/.test(lower)) {
    if (!connected) {
      return {
        label: "Connect GitHub",
        kind: "reconnect_github",
        payload: { href: "/settings" },
        reason: "GitHub is not connected.",
        attempts,
      };
    }
    return {
      label: "Restore GitHub read access",
      kind: "reconnect_github",
      payload: { href: "/settings" },
      reason: "GitHub read access failed, so the worker could not inspect the existing pull request.",
      attempts,
    };
  }
  if (/connect github to run this repository task/.test(lower)) {
    return {
      label: connected ? "Reconnect GitHub" : "Connect GitHub",
      kind: "reconnect_github",
      payload: { href: "/api/github/install" },
      reason: "Connect GitHub to run this repository task.",
      attempts,
    };
  }
  if (/github write access for \S+ is not available/.test(lower)) {
    return {
      label: connected ? "Reconnect GitHub" : "Connect GitHub",
      kind: "reconnect_github",
      payload: { href: "/settings" },
      reason: connected
        ? "GitHub rejected the current credentials."
        : "GitHub is not connected.",
      attempts,
    };
  }
  return null;
}

export function heuristicNeedsYouAction(input: {
  error: string;
  intention?: string;
  endState?: string;
  repoFullName?: string | null;
  attempts?: NeedsYouAttempt[];
  githubConnected?: boolean;
}): NeedsYouAction {
  const error = input.error.trim() || "The task could not be finished.";
  const combined = [error, input.intention ?? "", input.endState ?? ""]
    .filter(Boolean)
    .join("\n");
  const lower = combined.toLowerCase();
  const attempts = input.attempts ?? [];

  if (/included credit/.test(lower) && /ai gateway key/.test(lower)) {
    return {
      label: "Add your AI Gateway key",
      kind: "add_gateway_key",
      payload: { href: "/settings#ai-gateway-key" },
      reason: error,
      attempts,
    };
  }
  if (
    /insufficient_funds|positive credit balance|shared credit is unavailable|gateway balance is empty/.test(
      lower,
    ) ||
    /\b402\b/.test(lower)
  ) {
    if (/your ai gateway balance is empty/.test(lower)) {
      return {
        label: "Top up AI Gateway",
        kind: "custom",
        payload: { href: "https://vercel.com/dashboard" },
        reason: error,
        attempts,
      };
    }
    return {
      label: "Add your AI Gateway key",
      kind: "add_gateway_key",
      payload: { href: "/settings#ai-gateway-key" },
      reason: error,
      attempts,
    };
  }
  const closedPr = closedPullRequestNumber(combined);
  if (
    closedPr &&
    /(closed|cannot be checked|refus(?:e|ed) to duplicate|left the workspace unchanged|do not duplicate|avoid duplicating)/.test(
      lower,
    )
  ) {
    return {
      label: `Open a new pull request for ${remainingWorkHint(input.intention)}`,
      kind: "custom",
      payload: {},
      reason: `PR #${closedPr} was closed; open a new PR for ${remainingWorkHint(input.intention)}.`,
      attempts,
    };
  }

  const githubAction = structuredGithubNeedsYouAction({
    error: combined,
    repoFullName: input.repoFullName,
    attempts,
    githubConnected: input.githubConnected,
  });
  if (githubAction) return githubAction;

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
      label: "Try a different way to run this",
      kind: "switch_runner",
      payload: { runner: "cloud" },
      reason: "This run could not finish with the current setup.",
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

  if (/same unmet end state repeated/.test(lower)) {
    return {
      label: "Edit the end state",
      kind: "approve_scope",
      payload: {},
      reason: "The worker repeated the same unmet end state, so automatic recovery stopped.",
      attempts,
    };
  }

  if (/scope|too large|end state/.test(lower)) {
    return {
      label: "Approve a smaller scope",
      kind: "approve_scope",
      payload: {},
      reason: "The current scope is larger than this run could finish.",
      attempts,
    };
  }

  return {
    label: "Keep going with a smaller goal",
    kind: "approve_scope",
    payload: {},
    reason:
      "This task got stuck. I can continue if you want a smaller goal, or you can change the plan.",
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
  if (kind === "add_gateway_key") return { href: "/settings#ai-gateway-key" };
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
