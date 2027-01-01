export function planStepCount(steps: unknown): number {
  return Array.isArray(steps) ? steps.filter((step) => typeof step === "string" && step.trim()).length : 0;
}

export function planEndStateCount(endState: unknown): number {
  if (Array.isArray(endState)) {
    return endState.filter((item) => typeof item === "string" && item.trim()).length;
  }
  if (typeof endState !== "string") return 0;
  const lines = endState
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 1) return lines.length;
  return endState.trim() ? 1 : 0;
}

export function planCardSummary(input: { steps?: unknown; endState?: unknown }): string {
  return `Steps ${planStepCount(input.steps)} · End state ${planEndStateCount(input.endState)}`;
}

export function planCardTitle(intention: string): string {
  const trimmed = intention.trim() || "this task";
  return trimmed.toLowerCase().startsWith("start:")
    ? trimmed
    : `Start: ${trimmed}`;
}
