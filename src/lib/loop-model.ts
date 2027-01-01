export const LOOP_PHASES = [
  "intention",
  "research",
  "plan",
  "align",
  "execute",
  "review",
  "iterate",
  "push",
  "moniterate",
  "ready_for_review",
  "retro",
] as const;

export type LoopPhase = (typeof LOOP_PHASES)[number];

export const LOOP_PHASE_LABELS: Record<LoopPhase, string> = {
  intention: "Intention",
  research: "Research",
  plan: "Plan",
  align: "Align",
  execute: "Execute",
  review: "Review",
  iterate: "Iterate",
  push: "Push",
  moniterate: "Moniterate",
  ready_for_review: "Ready for review",
  retro: "Retro",
};

/** Old loop_phase values stored before the 11-step model. */
export const LEGACY_LOOP_PHASE_MAP = {
  implement: "execute",
  self_review: "review",
  publish: "push",
  monitor: "moniterate",
  fix_ci: "moniterate",
} as const;

export type LegacyLoopPhase = keyof typeof LEGACY_LOOP_PHASE_MAP;

export const MAX_CI_FIX_ATTEMPTS = 3;
export const MAX_SELF_REVIEW_ATTEMPTS = 2;
export const CI_POLL_INTERVAL_MS = 8_000;
export const CI_POLL_TIMEOUT_MS = 8 * 60_000;

export function isLoopPhase(value: unknown): value is LoopPhase {
  return typeof value === "string" && (LOOP_PHASES as readonly string[]).includes(value);
}

export function isLegacyLoopPhase(value: unknown): value is LegacyLoopPhase {
  return typeof value === "string" && value in LEGACY_LOOP_PHASE_MAP;
}

export function normalizeLoopPhase(value: unknown): LoopPhase | null {
  if (isLoopPhase(value)) return value;
  if (isLegacyLoopPhase(value)) return LEGACY_LOOP_PHASE_MAP[value];
  return null;
}

export function loopPhaseLabel(value: unknown): string {
  const phase = normalizeLoopPhase(value);
  return phase ? LOOP_PHASE_LABELS[phase] : "";
}

const NEXT_LOOP_PHASE: Record<LoopPhase, LoopPhase | null> = {
  intention: "research",
  research: "plan",
  plan: "align",
  align: "execute",
  execute: "review",
  review: "iterate",
  iterate: "execute",
  push: "moniterate",
  moniterate: "ready_for_review",
  ready_for_review: "retro",
  retro: null,
};

export function nextLoopPhase(
  current: unknown,
  options?: { reviewPassed?: boolean },
): LoopPhase | null {
  const phase = normalizeLoopPhase(current);
  if (!phase) return null;
  if (phase === "review" && options?.reviewPassed) return "push";
  return NEXT_LOOP_PHASE[phase];
}

export const FORCE_CI_FAIL_THEN_PASS = "__BUSYBOY_CI_FAIL_THEN_PASS__";
export const FORCE_CI_ALWAYS_FAIL = "__BUSYBOY_CI_ALWAYS_FAIL__";
export const FORCE_PR_RESULT_INTENTION = "__BUSYBOY_PR_RESULT__";
