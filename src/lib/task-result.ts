const MEMORY_NOTE_PATTERN = /(?:^|\n)MEMORY_NOTE:\s*[\s\S]*$/i;
const HARNESS_LOG_PATTERN =
  /(?:^|\n)(?:Changed files:|Diff stat:|Commands run:)\s*/i;
const MAX_CHANGED_FILES = 8;
const MAX_OUTCOME_CHARS = 220;

export type ChatTaskResultInput = {
  narrative: string;
  fallbackOutcome: string;
  prUrl?: string | null;
  changedFiles?: string[];
  note?: string | null;
};

export type TaskDetailResultInput = {
  chatResult: string;
  narrative?: string;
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

export function outcomeLine(narrative: string, fallback: string): string {
  const cleaned = stripHarnessLogs(narrative);
  const first =
    cleaned
      .split(/\n+/)
      .map((line) => line.trim())
      .find(Boolean) ?? fallback.trim();
  if (first.length <= MAX_OUTCOME_CHARS) return first;
  return `${first.slice(0, MAX_OUTCOME_CHARS - 1).trimEnd()}…`;
}

function uniqueFiles(files: string[] | undefined): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const file of files ?? []) {
    const value = file.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    unique.push(value);
    if (unique.length >= MAX_CHANGED_FILES) break;
  }
  return unique;
}

export function composeChatTaskResult(input: ChatTaskResultInput): string {
  const outcome = outcomeLine(input.narrative, input.fallbackOutcome);
  const lines = [outcome];
  const prUrl = input.prUrl?.trim() ?? "";
  if (prUrl && !outcome.includes(prUrl)) {
    lines.push(prUrl);
  }
  const note = input.note?.trim() ?? "";
  if (note && !prUrl && !outcome.includes(note)) {
    lines.push(note);
  }
  const files = uniqueFiles(input.changedFiles);
  if (files.length > 0) {
    lines.push(files.map((file) => `- ${file}`).join("\n"));
  }
  return lines.filter(Boolean).join("\n");
}

export function composeTaskDetailResult(input: TaskDetailResultInput): string {
  const parts = [input.chatResult.trim()];
  const narrative = stripHarnessLogs(input.narrative ?? "");
  if (narrative && narrative !== input.chatResult.trim() && !input.chatResult.includes(narrative)) {
    parts.push(narrative);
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
