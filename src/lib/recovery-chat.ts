import { parseNeedsYouAction } from "@/lib/needs-you-action";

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
    return payload.title.trim();
  }
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action) {
    return action.label.endsWith("?") ? action.label : `${action.label}?`;
  }
  return fallback;
}

export function recoveryReason(
  payload: Record<string, unknown> | null | undefined,
  fallback: string,
): string {
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action?.reason) return action.reason;
  if (typeof payload?.reason === "string" && payload.reason.trim()) {
    return payload.reason.trim();
  }
  return fallback;
}

export function recoveryStripLabel(
  payload: Record<string, unknown> | null | undefined,
  fallback: string,
): string {
  const action = parseNeedsYouAction(payload?.needsYouAction);
  if (action) return action.label.replace(/\?$/, "");
  if (typeof payload?.label === "string" && payload.label.trim()) {
    return payload.label.trim().replace(/\?$/, "");
  }
  return fallback.replace(/\?$/, "");
}
