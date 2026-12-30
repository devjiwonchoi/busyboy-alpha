import { isBareAcknowledgement } from "./phatic";

const ATTACHMENT_PLACEHOLDER = "(attachment)";

export function userTypedConfirmAction(
  message: string,
): "approve" | "edit" | "hold" | null {
  const trimmed = message.trim();
  if (!trimmed || trimmed === ATTACHMENT_PLACEHOLDER) return null;
  if (isBareAcknowledgement(trimmed)) return "approve";

  const text = trimmed.toLowerCase();
  if (
    /^(approve|approved|yes|ok|okay|go|confirm|응+|어+|좋아|진행|승인|그래|오케이|ㅇㅇ)\b/.test(
      text,
    ) ||
    /^(응|좋아|진행해|진행해줘|승인해|ㅇㅇ)$/.test(trimmed) ||
    /\b(approve|approved|승인)\b/.test(text)
  ) {
    return "approve";
  }
  if (
    /^(hold|wait|pause|보류|잠깐|대기)\b/.test(text) ||
    /^(보류|보류해)$/.test(trimmed) ||
    /\b(hold|보류)\b/.test(text)
  ) {
    return "hold";
  }
  if (
    /^(edit|change|revise|수정|바꿔|고쳐)\b/.test(text) ||
    /^(수정|수정해|바꿔줘)$/.test(trimmed)
  ) {
    return "edit";
  }
  return null;
}

/** Chat-path approval must come from the user's typed text, never from attachment content. */
export function isUserOriginatedApproval(typed: string): boolean {
  return userTypedConfirmAction(typed) === "approve";
}
