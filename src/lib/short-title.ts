const REPO_PREFIX =
  /\b(?:https?:\/\/github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/g;

const DANGLING_WORDS = new Set([
  "a",
  "an",
  "the",
  "to",
  "for",
  "of",
  "in",
  "on",
  "at",
  "and",
  "or",
  "with",
  "from",
  "by",
  "as",
  "into",
  "onto",
]);

function cleanTitleSource(input: {
  intention?: string | null;
  endState?: string | null;
  repoFullName?: string | null;
}): string {
  const source =
    input.intention?.trim() || input.endState?.trim() || "Untitled task";
  let text = source.split("\n")[0] ?? source;
  text = text.replace(/`+/g, " ");
  if (input.repoFullName?.trim()) {
    text = text.replaceAll(input.repoFullName.trim(), " ");
  }
  text = text.replace(/https?:\/\/\S+/g, " ");
  text = text.replace(REPO_PREFIX, " ");
  text = text.replace(/[_*#]+/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

function clipTitleWords(words: string[]): string[] {
  const clipped = words.slice(0, 6);
  while (
    clipped.length > 3 &&
    DANGLING_WORDS.has(clipped[clipped.length - 1]!.toLowerCase().replace(/[^a-z]/g, ""))
  ) {
    clipped.pop();
  }
  return clipped;
}

export function fallbackShortTitle(input: {
  intention?: string | null;
  endState?: string | null;
  repoFullName?: string | null;
}): string {
  const text = cleanTitleSource(input);
  const clause = (text.split(/[,.;:!?]/)[0] ?? text).trim();
  const clauseWords = clause.split(" ").filter(Boolean);
  const words = clauseWords.length >= 3 ? clauseWords : text.split(" ").filter(Boolean);
  const clipped = clipTitleWords(words);
  if (clipped.length === 0) return "Untitled task";
  return clipped.join(" ");
}

export function normalizeShortTitle(
  value: string | null | undefined,
  fallback: {
    intention?: string | null;
    endState?: string | null;
    repoFullName?: string | null;
  },
): string {
  const trimmed = value?.replace(/`+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  if (!trimmed) return fallbackShortTitle(fallback);
  const words = trimmed.split(" ").filter(Boolean);
  if (words.length > 6) return clipTitleWords(words).join(" ");
  if (words.length < 3) return fallbackShortTitle(fallback);
  if (shouldRefreshShortTitle(trimmed, fallback)) return fallbackShortTitle(fallback);
  return words.join(" ");
}

export function shouldRefreshShortTitle(
  value: string | null | undefined,
  fallback: {
    intention?: string | null;
    endState?: string | null;
    repoFullName?: string | null;
  },
): boolean {
  const trimmed = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!trimmed) return true;
  const next = fallbackShortTitle(fallback);
  if (trimmed === next) return false;
  const words = trimmed.split(" ").filter(Boolean);
  const last = words[words.length - 1]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  if (!DANGLING_WORDS.has(last)) return false;
  const sourceWords = cleanTitleSource(fallback).split(" ").filter(Boolean);
  return sourceWords.slice(0, words.length).join(" ").toLowerCase() === trimmed.toLowerCase();
}

export function listTitle(task: {
  shortTitle?: string | null;
  intention?: string | null;
  endState?: string | null;
  repoFullName?: string | null;
}): string {
  return normalizeShortTitle(task.shortTitle, task);
}
