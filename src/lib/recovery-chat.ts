import { parseNeedsYouAction } from "@/lib/needs-you-action";
import { plainCardText, PLAIN_NEEDS_YOU_REASON, PLAIN_NEEDS_YOU_TITLE } from "@/lib/card-copy";

export function isExhaustedRecoveryMessage(message: {
  kind: string;
  payload?: Record<string, unknown> | null;
}): boolean {
  if (message.kind !== "confirmation") return false;
  if (message.payload?.recoveryExhausted === true) return true;
  if (message.payload?.recoveryState === "exhausted") return true;
  if (message.payload?.recoveryExhausted === false) return false;
  return Boolean(parseNeedsYouAction(message.payload?.needsYouAction));
}

export function isRecoveringStatusMessage(message: {
  kind: string;
  payload?: Record<string, unknown> | null;
}): boolean {
  return (
    (message.kind === "status" || message.kind === "assistant") &&
    message.payload?.recoveryState === "recovering"
  );
}

export function recoveryAttempts(payload?: Record<string, unknown> | null): number {
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action) return action.attempts.length;
  const raw = payload?.recoveryAttempts ?? payload?.attempts;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  if (Array.isArray(raw)) return raw.length;
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    return Number(raw.trim());
  }
  return 0;
}

export function recoveryTitle(
  payload: Record<string, unknown> | null | undefined,
  fallback: string,
): string {
  if (typeof payload?.title === "string" && payload.title.trim()) {
    return plainCardText(payload.title, PLAIN_NEEDS_YOU_TITLE);
  }
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action) {
    const label = plainCardText(action.label, PLAIN_NEEDS_YOU_TITLE.replace(/\?$/, ""));
    return label.endsWith("?") ? label : `${label}?`;
  }
  return plainCardText(fallback, PLAIN_NEEDS_YOU_TITLE);
}

export function recoveryReason(
  payload: Record<string, unknown> | null | undefined,
  fallback: string,
): string {
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action?.reason) return plainCardText(action.reason, PLAIN_NEEDS_YOU_REASON);
  if (typeof payload?.reason === "string" && payload.reason.trim()) {
    return plainCardText(payload.reason, PLAIN_NEEDS_YOU_REASON);
  }
  return plainCardText(fallback, PLAIN_NEEDS_YOU_REASON);
}

export function recoveryStripLabel(
  payload: Record<string, unknown> | null | undefined,
  fallback: string,
): string {
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action) {
    return plainCardText(action.label, PLAIN_NEEDS_YOU_TITLE).replace(/\?$/, "");
  }
  if (typeof payload?.label === "string" && payload.label.trim()) {
    return plainCardText(payload.label, PLAIN_NEEDS_YOU_TITLE).replace(/\?$/, "");
  }
  return plainCardText(fallback, PLAIN_NEEDS_YOU_TITLE).replace(/\?$/, "");
}
