export function isOpenTaskActionCard(input: {
  kind: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
}): boolean {
  if (input.kind !== "confirmation" || !input.taskId) return false;
  const payload = input.payload ?? {};
  if (payload.superseded === true || payload.skipped === true) return false;
  const decision = payload.decision;
  if (typeof decision === "string" && decision.trim()) return false;
  return true;
}

export function uniquePendingTaskCards<T extends { taskId?: string | null; id: string }>(
  cards: T[],
): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (let index = cards.length - 1; index >= 0; index -= 1) {
    const card = cards[index];
    if (!card) continue;
    const key = card.taskId?.trim() || `message:${card.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(card);
  }
  return unique.reverse();
}
