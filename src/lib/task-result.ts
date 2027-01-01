const MEMORY_NOTE_PATTERN = /(?:^|\n)MEMORY_NOTE:\s*[\s\S]*$/i;
const HARNESS_LOG_PATTERN =
  /(?:^|\n)(?:Changed files:|Diff stat:|Commands run:)\s*/i;
const MAX_OUTCOME_CHARS = 220;
const MAX_NEXT_CHARS = 160;
const GITHUB_PULL_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/([0-9]+)$/;

const FILE_PATH_PATTERN =
  /(?:[A-Za-z][A-Za-z0-9_.-]*\/)+[A-Za-z0-9_.-]+|\b[A-Za-z0-9_.-]+\.(?:[cm]?[jt]sx?|json|md|css|scss|yml|yaml|toml|txt|py|go|rs|java|kt|rb|php|html|svg|png|jpe?g|gif|webp|lock|map)\b/i;
const DIFF_STAT_PATTERN =
  /\b\d+\s+files?\s+changed\b|\binsertions?\(\+\)|\bdeletions?\(-\)|(?:^|\n)\s*\S+\s+\|\s+\d+/i;
const COMMAND_LOG_PATTERN =
  /(?:^|\n)\s*(?:Commands run:|Diff stat:|Changed files:|\$\s+\S)|(?:^|\n)\s*(?:pnpm|npm|yarn|npx|git|gh)\s+\S+/i;
const WORK_LOG_HEADER_PATTERN =
  /(?:^|\n)\s*(?:#{1,6}\s+\S|Sandbox run finished\.?|Result\b)/i;
const DONE_CLAIM_PATTERN =
  /\b(?:done|complete(?:d)?|finished|merged)\b|완료(?:했|됐|되었|입니다)|마쳤|끝냈/i;

export type PrState = "open" | "merged" | "closed" | "none" | "unknown";
export type CiState = "passing" | "failing" | "pending" | "unknown" | "none";
export type TaskChatKind = "done" | "failed" | "needs_you" | "retry";

export type TaskResultSource = {
  title: string;
  url: string;
};

export type StructuredTaskResult = {
  outcome: string;
  prUrl: string | null;
  prState: PrState;
  ciState: CiState;
  next: string | null;
  kind?: TaskChatKind;
  deliverable?: string | null;
  sources?: TaskResultSource[];
};

export type TaskDetailResultInput = {
  chatResult: string;
  narrative?: string;
  changedFiles?: string[];
  diffStat?: string | null;
  commandsRun?: string[];
};

export function stripMemoryNote(text: string): string {
  return text.replace(MEMORY_NOTE_PATTERN, "").trim();
}

export function stripHarnessLogs(text: string): string {
  const cleaned = stripMemoryNote(text);
  const index = cleaned.search(HARNESS_LOG_PATTERN);
  return (index >= 0 ? cleaned.slice(0, index) : cleaned).trim();
}

export function parseGithubPullUrl(prUrl: string | null | undefined): {
  owner: string;
  repo: string;
  number: number;
  url: string;
} | null {
  const url = prUrl?.trim() ?? "";
  const match = url.match(GITHUB_PULL_URL);
  if (!match) return null;
  return {
    owner: match[1] ?? "",
    repo: match[2] ?? "",
    number: Number(match[3]),
    url,
  };
}

export function prMarkdownLink(prUrl: string): string | null {
  const parsed = parseGithubPullUrl(prUrl);
  if (!parsed) return null;
  return `[PR #${parsed.number}](${parsed.url})`;
}

export function chatLineCount(text: string): number {
  return text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

function withoutUrls(text: string): string {
  return text
    .replace(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/g, "")
    .replace(/https?:\/\/\S+/g, "");
}

export function chatContainsWorkLog(text: string): boolean {
  const visible = withoutUrls(text);
  return (
    FILE_PATH_PATTERN.test(visible) ||
    DIFF_STAT_PATTERN.test(visible) ||
    COMMAND_LOG_PATTERN.test(visible) ||
    WORK_LOG_HEADER_PATTERN.test(visible) ||
    /Sandbox run finished/i.test(visible)
  );
}

export function isSafeOutcomeSentence(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (value.length > MAX_OUTCOME_CHARS) return false;
  if (/\n/.test(value)) return false;
  if (chatContainsWorkLog(value)) return false;
  if (/https?:\/\//i.test(value)) return false;
  return true;
}

export function isSafeNextLine(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (value.length > MAX_NEXT_CHARS) return false;
  if (/\n/.test(value)) return false;
  if (chatContainsWorkLog(value)) return false;
  return true;
}

function oneSentence(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (!collapsed) return collapsed;
  const match = collapsed.match(/^(.+?[.!?。？！])(?:\s+|$)/);
  return (match?.[1] ?? collapsed).trim();
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function fallbackOutcome(input: {
  kind?: TaskChatKind;
  prUrl?: string | null;
  ciState?: CiState;
}): string {
  const kind = input.kind ?? "done";
  if (kind === "failed") {
    return "The task could not be finished.";
  }
  if (kind === "needs_you") {
    return "The requested end state is not in place yet.";
  }
  if (kind === "retry") {
    return "Retrying the approved task.";
  }
  if (input.ciState === "failing") {
    return "The change is in place, but CI is failing so this is not finished.";
  }
  if (input.prUrl) {
    return "Opened a pull request with the requested change.";
  }
  return "The requested work is finished.";
}

export function defaultNextLine(input: {
  kind?: TaskChatKind;
  prUrl?: string | null;
  prState?: PrState;
  ciState?: CiState;
}): string | null {
  const kind = input.kind ?? "done";
  if (kind === "failed" || kind === "needs_you") {
    return "Retry the task or edit the end state.";
  }
  if (input.ciState === "failing") {
    return "CI is failing, so this is still incomplete.";
  }
  if (input.prUrl && (input.prState === "open" || input.prState === "unknown")) {
    return "Please review the pull request.";
  }
  return null;
}

function sanitizeOutcome(input: StructuredTaskResult): string {
  const candidate = clip(oneSentence(input.outcome), MAX_OUTCOME_CHARS);
  const claimsDone = DONE_CLAIM_PATTERN.test(candidate);
  if (
    isSafeOutcomeSentence(candidate) &&
    !(input.ciState === "failing" && claimsDone) &&
    !(input.kind === "needs_you" && claimsDone) &&
    !(input.kind === "failed" && claimsDone)
  ) {
    return candidate;
  }
  return fallbackOutcome(input);
}

function sanitizeNext(input: StructuredTaskResult): string | null {
  const fallback = defaultNextLine(input);
  const candidate = input.next?.trim() ?? "";
  if (candidate && isSafeNextLine(candidate)) {
    if (input.ciState === "failing" && DONE_CLAIM_PATTERN.test(candidate)) {
      return fallback;
    }
    return clip(candidate, MAX_NEXT_CHARS);
  }
  return fallback;
}

function sanitizeDeliverable(text: string | null | undefined): string {
  const cleaned = stripHarnessLogs(text ?? "");
  if (!cleaned) return "";
  return cleaned.slice(0, 8_000).trim();
}

function sourceLines(
  sources: TaskResultSource[] | undefined,
  already: string,
): string[] {
  if (!sources?.length) return [];
  const lines: string[] = [];
  for (const source of sources) {
    const url = source.url?.trim();
    if (!url || already.includes(url)) continue;
    const title = source.title?.trim() || url;
    lines.push(`[${title}](${url})`);
  }
  return lines;
}

export function composeChatTaskResult(input: StructuredTaskResult): string {
  const outcome = sanitizeOutcome(input);
  const lines = [outcome];
  const prLink = input.prUrl ? prMarkdownLink(input.prUrl) : null;
  if (prLink) {
    lines.push(prLink);
    const next = sanitizeNext(input);
    if (next) lines.push(next);
    return lines.filter(Boolean).slice(0, 3).join("\n");
  }

  const deliverable =
    input.kind === "failed" || input.kind === "needs_you" || input.kind === "retry"
      ? ""
      : sanitizeDeliverable(input.deliverable);
  if (deliverable && deliverable !== outcome) {
    lines.push(deliverable);
    lines.push(...sourceLines(input.sources, lines.join("\n")));
    const next = sanitizeNext(input);
    if (next) lines.push(next);
    return lines.filter(Boolean).join("\n\n");
  }

  const next = sanitizeNext(input);
  if (next) lines.push(next);
  return lines.filter(Boolean).slice(0, 3).join("\n");
}

export function composeTaskDetailResult(input: TaskDetailResultInput): string {
  const parts = [input.chatResult.trim()];
  const narrative = stripHarnessLogs(input.narrative ?? "");
  if (narrative && narrative !== input.chatResult.trim() && !input.chatResult.includes(narrative)) {
    parts.push(narrative);
  }
  const files = [...new Set((input.changedFiles ?? []).map((file) => file.trim()).filter(Boolean))];
  if (files.length > 0) {
    parts.push(`Changed files:\n${files.map((file) => `- ${file}`).join("\n")}`);
  }
  const diffStat = input.diffStat?.trim() ?? "";
  if (diffStat) {
    parts.push(`Diff stat:\n${diffStat}`);
  }
  const commands = (input.commandsRun ?? [])
    .map((command) => command.trim())
    .filter(Boolean);
  if (commands.length > 0) {
    parts.push(`Commands run:\n${commands.map((command) => `- ${command}`).join("\n")}`);
  }
  return parts.filter(Boolean).join("\n\n");
}

export function chatResultHasCommandLog(text: string): boolean {
  return /(?:^|\n)Commands run:/i.test(text) || /(?:^|\n)Diff stat:/i.test(text);
}

export function detailResultHasCommands(text: string): boolean {
  return /(?:^|\n)Commands run:/i.test(text);
}

export function outcomeLine(narrative: string, fallback: string): string {
  const cleaned = stripHarnessLogs(narrative);
  const first =
    cleaned
      .split(/\n+/)
      .map((line) => line.trim())
      .find(Boolean) ?? fallback.trim();
  return clip(first, MAX_OUTCOME_CHARS);
}
