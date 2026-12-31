import { parseGithubPullUrl } from "./task-result";

export type ExistingWorkTarget = {
  prNumber: number | null;
  branch: string | null;
  reuseExisting: boolean;
};

const PR_NUMBER_PATTERNS = [
  /\b(?:PR|pull request)\s*#?\s*(\d+)\b/i,
  /github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/(\d+)/i,
  /(?:기존|existing)\s*(?:PR|pull request)\s*#?\s*(\d+)/i,
];

const BRANCH_PATTERNS = [
  /\b(?:branch|브랜치)\s+[`'"]?([A-Za-z0-9._/-]+)[`'"]?/i,
  /\b(?:on|to|into)\s+(?:the\s+)?(?:existing\s+)?branch\s+[`'"]?([A-Za-z0-9._/-]+)[`'"]?/i,
  /\b(busyboy\/task-[A-Za-z0-9]{1,40})\b/,
  /\b(cursor\/[A-Za-z0-9._/-]+)\b/,
];

const REUSE_HINT =
  /\b(existing branch|same branch|existing PR|same PR|head branch|push to (?:the )?(?:existing|same)|update (?:the )?(?:existing )?PR)\b|기존\s*브랜치|같은\s*브랜치|기존\s*PR|그\s*브랜치/i;

function taskText(input: {
  intention: string;
  endState: string;
  steps?: string[];
}): string {
  return [input.intention, input.endState, ...(input.steps ?? [])].join("\n");
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.trim();
    if (value) return value;
  }
  return null;
}

export function parseExistingWorkTarget(input: {
  intention: string;
  endState: string;
  steps?: string[];
}): ExistingWorkTarget {
  const text = taskText(input);
  const url = text.match(
    /https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+/,
  )?.[0];
  const parsedUrl = url ? parseGithubPullUrl(url) : null;
  const prRaw = firstMatch(text, PR_NUMBER_PATTERNS);
  const prNumber = parsedUrl?.number ?? (prRaw ? Number(prRaw) : null);
  const branchRaw = firstMatch(text, BRANCH_PATTERNS);
  const branch =
    branchRaw &&
    !branchRaw.includes("..") &&
    !/^\d+$/.test(branchRaw) &&
    (branchRaw.includes("/") || /^(busyboy|cursor)\b/.test(branchRaw))
      ? branchRaw
      : null;
  const reuseExisting =
    Boolean(prNumber) ||
    Boolean(branch) ||
    REUSE_HINT.test(text);
  return {
    prNumber: Number.isInteger(prNumber) && (prNumber ?? 0) > 0 ? prNumber : null,
    branch,
    reuseExisting,
  };
}

export function taskRequestsPullRequest(input: {
  intention: string;
  endState: string;
  steps?: string[];
}): boolean {
  const text = taskText(input);
  return (
    /\bPRs?\b|pull requests?|풀\s*리퀘스트/i.test(text) ||
    parseExistingWorkTarget(input).reuseExisting ||
    text.includes("__BUSYBOY_PR_RESULT__") ||
    text.includes("__BUSYBOY_CI_FAIL_THEN_PASS__") ||
    text.includes("__BUSYBOY_CI_ALWAYS_FAIL__")
  );
}
