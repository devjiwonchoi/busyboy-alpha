const INTERNAL_JARGON =
  /\b(runner|checkout|check out|branch reference|saved branch|recovery options?|recovery attempts?|git cannot resolve|sandbox|worktree)\b|\btried \d+\b/i;

export const PLAIN_NEEDS_YOU_TITLE = "Should I keep going with a smaller goal?";
export const PLAIN_NEEDS_YOU_REASON =
  "This task got stuck. I can continue if you want a smaller goal, or you can change the plan.";

export function hasInternalJargon(text: string | null | undefined): boolean {
  return Boolean(text && INTERNAL_JARGON.test(text));
}

export function plainCardText(
  text: string | null | undefined,
  fallback: string,
): string {
  const value = text?.trim() ?? "";
  if (!value || hasInternalJargon(value)) return fallback;
  return value;
}

export function plainNeedsYouCopy(input: {
  label?: string | null;
  reason?: string | null;
  title?: string | null;
}): { label: string; reason: string; title: string } {
  const label = plainCardText(input.label, "Keep going with a smaller goal");
  const reason = plainCardText(input.reason, PLAIN_NEEDS_YOU_REASON);
  const titleFallback =
    label === "Keep going with a smaller goal"
      ? PLAIN_NEEDS_YOU_TITLE
      : label.endsWith("?")
        ? label
        : `${label}?`;
  const title = plainCardText(input.title, titleFallback);
  return { label, reason, title };
}

export function sanitizeNeedsYouCopy<T extends {
  label: string;
  reason: string;
}>(action: T): T {
  const copy = plainNeedsYouCopy(action);
  return {
    ...action,
    label: copy.label,
    reason: copy.reason,
  };
}

export function sanitizeCardOptionLabel(label: string): string {
  return plainCardText(label, "Keep going with a smaller goal");
}

export function sanitizeConfirmationPayload(
  payload: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!payload) return payload ?? null;
  const next = { ...payload };
  if (typeof next.title === "string") {
    next.title = plainCardText(next.title, PLAIN_NEEDS_YOU_TITLE);
  }
  if (typeof next.reason === "string") {
    next.reason = plainCardText(next.reason, PLAIN_NEEDS_YOU_REASON);
  }
  if (next.needsYouAction && typeof next.needsYouAction === "object") {
    const action = next.needsYouAction as Record<string, unknown>;
    const copy = plainNeedsYouCopy({
      label: typeof action.label === "string" ? action.label : null,
      reason: typeof action.reason === "string" ? action.reason : null,
      title: typeof next.title === "string" ? next.title : null,
    });
    next.needsYouAction = {
      ...action,
      label: copy.label,
      reason: copy.reason,
    };
    next.title = copy.title;
    next.reason = copy.reason;
  }
  if (Array.isArray(next.options)) {
    next.options = next.options.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      const row = item as Record<string, unknown>;
      if (typeof row.label !== "string") return item;
      return { ...row, label: sanitizeCardOptionLabel(row.label) };
    });
  }
  return next;
}
