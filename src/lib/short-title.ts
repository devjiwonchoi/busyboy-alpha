const REPO_PREFIX =
  /\b(?:https?:\/\/github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/g;

export function fallbackShortTitle(input: {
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
  text = text.replace(/\s+/g, " ").trim();
  const words = text.split(" ").filter(Boolean).slice(0, 6);
  if (words.length === 0) return "Untitled task";
  return words.join(" ");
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
  if (words.length > 6) return words.slice(0, 6).join(" ");
  if (words.length < 3) return fallbackShortTitle(fallback);
  return words.join(" ");
}

export function listTitle(task: {
  shortTitle?: string | null;
  intention?: string | null;
  endState?: string | null;
  repoFullName?: string | null;
}): string {
  return normalizeShortTitle(task.shortTitle, task);
}
