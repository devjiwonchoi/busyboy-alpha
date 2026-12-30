import { isBareAcknowledgement } from "./phatic";

const ATTACHMENT_PLACEHOLDER = "(attachment)";

const APPROVE_START =
  /^(?:#\d+\s+)?(?:please\s+|pls\s+)?(?:approve|approved|yes|ok|okay|go|confirm|응+|어+|좋아|진행|승인|그래|오케이|ㅇㅇ)\b/u;

const APPROVE_EXACT = /^(?:#\d+\s+)?(?:응|좋아|진행해|진행해줘|승인해|ㅇㅇ)$/u;

const HOLD_START = /^(?:#\d+\s+)?(?:hold|wait|pause|보류|잠깐|대기)\b/u;

const HOLD_EXACT = /^(?:#\d+\s+)?(?:보류|보류해)$/u;

const EDIT_START = /^(?:#\d+\s+)?(?:edit|change|revise|수정|바꿔|고쳐)\b/u;

const EDIT_EXACT = /^(?:#\d+\s+)?(?:수정|수정해|바꿔줘)$/u;

function withoutQuotedText(message: string): string {
  return message
    .replace(/"[^"]*"/g, " ")
    .replace(/'[^']*'/g, " ")
    .replace(/“[^”]*”/g, " ")
    .replace(/‘[^’]*’/g, " ");
}

export function refusesTypedApproval(message: string): boolean {
  const text = withoutQuotedText(message);
  const lower = text.toLowerCase();
  return (
    /(?:\b(?:do not|don't|dont|never|cannot|can't)\b[\s\S]{0,40}\b(?:approve|approved|confirm)\b)/.test(
      lower,
    ) ||
    /\bnot\s+approve\b/.test(lower) ||
    /승인\s*하지\s*마/.test(text) ||
    /승인하지\s*마/.test(text) ||
    /승인\s*안/.test(text) ||
    /승인안/.test(text)
  );
}

function asksToHold(message: string): boolean {
  const text = withoutQuotedText(message).trim();
  const lower = text.toLowerCase();
  return (
    HOLD_START.test(lower) ||
    HOLD_EXACT.test(text) ||
    /\b(?:hold|wait|pause|보류)\b/u.test(lower)
  );
}

function isUnambiguousApproval(message: string): boolean {
  const text = withoutQuotedText(message).trim();
  if (!text || refusesTypedApproval(message) || asksToHold(message)) return false;
  if (isBareAcknowledgement(text)) return true;
  const lower = text.toLowerCase();
  return APPROVE_START.test(lower) || APPROVE_EXACT.test(text);
}

export function userTypedConfirmAction(
  message: string,
): "approve" | "edit" | "hold" | null {
  const trimmed = message.trim();
  if (!trimmed || trimmed === ATTACHMENT_PLACEHOLDER) return null;
  if (asksToHold(trimmed)) return "hold";
  if (refusesTypedApproval(trimmed)) return null;
  if (isUnambiguousApproval(trimmed)) return "approve";
  const text = withoutQuotedText(trimmed).trim();
  const lower = text.toLowerCase();
  if (EDIT_START.test(lower) || EDIT_EXACT.test(text)) return "edit";
  return null;
}

/** Chat-path approval must come from the user's typed text, never from attachment content. */
export function isUserOriginatedApproval(typed: string): boolean {
  return userTypedConfirmAction(typed) === "approve";
}
