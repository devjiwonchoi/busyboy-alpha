const GITHUB_PULL_URL =
  /https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[0-9]+/g;

export function pullRequestLine(prUrl: string): string {
  return `Pull request: ${prUrl}`;
}

export function withPullRequestUrl(
  text: string,
  prUrl: string | null | undefined,
): string {
  const url = prUrl?.trim() ?? "";
  if (!url) return text;
  if (text.includes(url)) return text;
  const body = text.trim();
  return body ? `${pullRequestLine(url)}\n\n${body}` : pullRequestLine(url);
}

export function githubPullUrls(text: string): string[] {
  return [...text.matchAll(GITHUB_PULL_URL)].map((match) => match[0]);
}

export function splitTextWithPullUrls(
  text: string,
): Array<{ type: "text" | "url"; value: string }> {
  const parts: Array<{ type: "text" | "url"; value: string }> = [];
  let lastIndex = 0;
  for (const match of text.matchAll(GITHUB_PULL_URL)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      parts.push({ type: "text", value: text.slice(lastIndex, index) });
    }
    parts.push({ type: "url", value: match[0] });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push({ type: "text", value: text.slice(lastIndex) });
  }
  return parts.length > 0 ? parts : [{ type: "text", value: text }];
}
