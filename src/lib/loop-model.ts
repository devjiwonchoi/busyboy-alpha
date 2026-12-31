export const LOOP_PHASES = [
  "align",
  "implement",
  "self_review",
  "publish",
  "monitor",
  "fix_ci",
  "ready_for_review",
  "retro",
] as const;

export type LoopPhase = (typeof LOOP_PHASES)[number];

export const LOOP_PHASE_LABELS: Record<LoopPhase, string> = {
  align: "Align",
  implement: "Implement",
  self_review: "Self-review",
  publish: "Open draft PR",
  monitor: "Monitor CI",
  fix_ci: "Fix CI",
  ready_for_review: "Ready for review",
  retro: "Retro",
};

export const MAX_CI_FIX_ATTEMPTS = 3;
export const MAX_SELF_REVIEW_ATTEMPTS = 2;
export const CI_POLL_INTERVAL_MS = 8_000;
export const CI_POLL_TIMEOUT_MS = 8 * 60_000;

export function isLoopPhase(value: unknown): value is LoopPhase {
  return typeof value === "string" && (LOOP_PHASES as readonly string[]).includes(value);
}

export function normalizeLoopPhase(value: unknown): LoopPhase | null {
  return isLoopPhase(value) ? value : null;
}

export const FORCE_CI_FAIL_THEN_PASS = "__BUSYBOY_CI_FAIL_THEN_PASS__";
export const FORCE_CI_ALWAYS_FAIL = "__BUSYBOY_CI_ALWAYS_FAIL__";
export const FORCE_PR_RESULT_INTENTION = "__BUSYBOY_PR_RESULT__";
