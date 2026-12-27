const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

export function containsHangul(text: string): boolean {
  return HANGUL.test(text);
}

export function normalizeEndState(endState: string, sourceMessage: string): string {
  const trimmed = endState.trim();
  if (!trimmed) return trimmed;
  if (containsHangul(trimmed) || containsHangul(sourceMessage)) {
    return trimmed;
  }
  if (/^it should\b/i.test(trimmed)) {
    return trimmed;
  }
  return `It should ${trimmed}`;
}

export function mainErrorReply(message: string): string {
  if (containsHangul(message)) {
    return "메시지를 처리하는 중 문제가 생겼어. 잠시 후 다시 보내줘.";
  }
  return "Something went wrong while handling that message. Please try again.";
}
