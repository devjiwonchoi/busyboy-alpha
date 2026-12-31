import { MAX_FILE_BYTES, MAX_PATCH_CHARS, SandboxSecurityError } from "./sandbox-security";

export type PatchFileInput = {
  path: string;
  oldString?: string;
  newString?: string;
  replaceAll?: boolean;
  unifiedDiff?: string;
};

export type PatchFileResult = {
  content: string;
  replacements: number;
};

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  while (from <= haystack.length) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) break;
    count += 1;
    from = index + needle.length;
  }
  return count;
}

function splitKeepEnds(text: string): { lines: string[]; endsWithNewline: boolean } {
  if (text === "") return { lines: [], endsWithNewline: false };
  const endsWithNewline = text.endsWith("\n");
  const lines = text.split("\n");
  if (endsWithNewline) lines.pop();
  return { lines, endsWithNewline };
}

function joinLines(lines: string[], endsWithNewline: boolean): string {
  if (lines.length === 0) return endsWithNewline ? "\n" : "";
  return endsWithNewline ? `${lines.join("\n")}\n` : lines.join("\n");
}

type DiffHunk = {
  oldStart: number;
  oldCount: number;
  lines: Array<{ kind: " " | "-" | "+"; text: string }>;
};

function parseUnifiedDiff(diff: string): DiffHunk[] {
  const raw = diff.replace(/\r\n/g, "\n");
  if (!raw.trim()) {
    throw new SandboxSecurityError("unified_diff is empty");
  }
  if (raw.length > MAX_PATCH_CHARS) {
    throw new SandboxSecurityError("unified_diff exceeds the patch cap");
  }
  const lines = raw.split("\n");
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;

  for (const line of lines) {
    if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("diff ") || line.startsWith("index ")) {
      continue;
    }
    const header = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (header) {
      current = {
        oldStart: Number(header[1]),
        oldCount: header[2] == null ? 1 : Number(header[2]),
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (!current) {
      if (!line.trim()) continue;
      throw new SandboxSecurityError("unified_diff is missing a @@ hunk header");
    }
    if (line.startsWith("\\")) continue;
    if (!line) continue;
    const kind = line[0];
    if (kind !== " " && kind !== "-" && kind !== "+") {
      throw new SandboxSecurityError(`unified_diff has an invalid hunk line: ${line.slice(0, 80)}`);
    }
    current.lines.push({ kind, text: line.slice(1) });
  }

  if (hunks.length === 0) {
    throw new SandboxSecurityError("unified_diff contains no hunks");
  }
  return hunks;
}

function hunkOldLines(hunk: DiffHunk): string[] {
  return hunk.lines.filter((line) => line.kind !== "+").map((line) => line.text);
}

function hunkNewLines(hunk: DiffHunk): string[] {
  return hunk.lines.filter((line) => line.kind !== "-").map((line) => line.text);
}

function findHunkIndex(fileLines: string[], hunk: DiffHunk): number {
  const expected = hunkOldLines(hunk);
  if (expected.length === 0) {
    const index = Math.max(0, hunk.oldStart - 1);
    return Math.min(index, fileLines.length);
  }
  const preferred = Math.max(0, hunk.oldStart - 1);
  const matchesAt = (start: number) =>
    start >= 0 &&
    start + expected.length <= fileLines.length &&
    expected.every((line, offset) => fileLines[start + offset] === line);

  if (matchesAt(preferred)) return preferred;

  const matches: number[] = [];
  for (let start = 0; start <= fileLines.length - expected.length; start += 1) {
    if (matchesAt(start)) matches.push(start);
  }
  if (matches.length === 1) return matches[0] ?? preferred;
  if (matches.length === 0) {
    throw new SandboxSecurityError(
      `unified_diff hunk at line ${hunk.oldStart} did not match the current file`,
    );
  }
  throw new SandboxSecurityError(
    `unified_diff hunk at line ${hunk.oldStart} is ambiguous: context matches ${matches.length} places`,
  );
}

export function applyUnifiedDiff(original: string, diff: string): string {
  const hunks = parseUnifiedDiff(diff);
  const parsed = splitKeepEnds(original);
  const next = [...parsed.lines];
  let offset = 0;
  for (const hunk of hunks) {
    const start = findHunkIndex(next, {
      ...hunk,
      oldStart: hunk.oldStart + offset,
    });
    const oldLines = hunkOldLines(hunk);
    const newLines = hunkNewLines(hunk);
    next.splice(start, oldLines.length, ...newLines);
    offset += newLines.length - oldLines.length;
  }
  const endsWithNewline =
    parsed.endsWithNewline || (original === "" && diff.includes("\n+"));
  return joinLines(next, original === "" ? true : endsWithNewline);
}

export function applyExactReplace(input: {
  content: string;
  oldString: string;
  newString: string;
  replaceAll?: boolean;
}): PatchFileResult {
  if (typeof input.oldString !== "string" || input.oldString.length === 0) {
    throw new SandboxSecurityError("old_string is required for an exact replace");
  }
  if (typeof input.newString !== "string") {
    throw new SandboxSecurityError("new_string is required for an exact replace");
  }
  if (input.oldString === input.newString) {
    throw new SandboxSecurityError("old_string and new_string are identical");
  }
  if (input.oldString.length > MAX_PATCH_CHARS || input.newString.length > MAX_PATCH_CHARS) {
    throw new SandboxSecurityError("Patch strings exceed the patch cap");
  }
  const matches = countOccurrences(input.content, input.oldString);
  if (matches === 0) {
    throw new SandboxSecurityError("No match for old_string in the target file");
  }
  if (matches > 1 && !input.replaceAll) {
    throw new SandboxSecurityError(
      `Ambiguous match: old_string occurs ${matches} times. Pass replace_all or include more surrounding context.`,
    );
  }
  const content = input.replaceAll
    ? input.content.split(input.oldString).join(input.newString)
    : input.content.replace(input.oldString, input.newString);
  return { content, replacements: input.replaceAll ? matches : 1 };
}

export function applyFilePatch(original: string | null, input: PatchFileInput): PatchFileResult {
  if (original == null) {
    throw new SandboxSecurityError(`File not found: ${input.path}`);
  }
  const hasDiff = typeof input.unifiedDiff === "string" && input.unifiedDiff.trim().length > 0;
  const hasReplace =
    typeof input.oldString === "string" || typeof input.newString === "string";
  if (hasDiff && hasReplace) {
    throw new SandboxSecurityError("Provide either old_string/new_string or unified_diff, not both");
  }
  if (!hasDiff && !hasReplace) {
    throw new SandboxSecurityError("Provide old_string and new_string, or unified_diff");
  }

  const result = hasDiff
    ? { content: applyUnifiedDiff(original, input.unifiedDiff ?? ""), replacements: 1 }
    : applyExactReplace({
        content: original,
        oldString: input.oldString ?? "",
        newString: input.newString ?? "",
        replaceAll: input.replaceAll,
      });

  if (Buffer.byteLength(result.content, "utf8") > MAX_FILE_BYTES) {
    throw new SandboxSecurityError("Patched file exceeds the sandbox write cap");
  }
  return result;
}
