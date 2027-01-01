export function planCardTitle(intention: string): string {
  const trimmed = intention.trim() || "this task";
  return trimmed.toLowerCase().startsWith("start:")
    ? trimmed
    : `Start: ${trimmed}`;
}
