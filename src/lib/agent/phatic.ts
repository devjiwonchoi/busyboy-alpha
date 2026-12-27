const TRAILING_PUNCTUATION = /[\s!?？。.~…,，]+$/u;
const LAUGHTER = /^(?:ㅋ+|ㅎ+|ㅋㅎ+|ㅎㅋ+|lol|lmao|haha+|hehe+)$/iu;

const GREETING_OR_PHATIC = new Set(
  [
    "안녕",
    "안녕하세요",
    "안녕하십니까",
    "하이",
    "ㅎㅇ",
    "헬로",
    "반가워",
    "반가워요",
    "고마워",
    "고맙습니다",
    "감사",
    "감사해요",
    "감사합니다",
    "hello",
    "hi",
    "hey",
    "yo",
    "sup",
    "thanks",
    "thank you",
    "thx",
    "good morning",
    "good night",
  ].map((value) => value.toLowerCase()),
);

const BARE_ACKNOWLEDGEMENT = new Set(
  ["응", "ㅇㅇ", "네", "넵", "예", "ㅇㅋ", "ok", "okay", "yes", "yep", "sure"].map(
    (value) => value.toLowerCase(),
  ),
);

export function normalizePhaticMessage(message: string): string {
  return message
    .trim()
    .toLowerCase()
    .replace(TRAILING_PUNCTUATION, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isGreetingOrPhatic(message: string): boolean {
  const normalized = normalizePhaticMessage(message);
  if (!normalized) return false;
  if (LAUGHTER.test(normalized)) return true;
  return GREETING_OR_PHATIC.has(normalized);
}

export function isBareAcknowledgement(message: string): boolean {
  const normalized = normalizePhaticMessage(message);
  if (!normalized) return false;
  return BARE_ACKNOWLEDGEMENT.has(normalized);
}

export function isCasualChatOnly(message: string): boolean {
  return isGreetingOrPhatic(message) || isBareAcknowledgement(message);
}
