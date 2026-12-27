const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

export function containsHangul(text: string): boolean {
  return HANGUL.test(text);
}

export function prefersKorean(...parts: Array<string | null | undefined>): boolean {
  return parts.some((part) => Boolean(part && containsHangul(part)));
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
