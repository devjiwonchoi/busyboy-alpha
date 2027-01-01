import type { TaskCheckEvidenceRef, TaskCheckKind, TaskCheckStatus } from "@/lib/db/schema";

export type PublicCheckEvidence = {
  kind: TaskCheckEvidenceRef["kind"];
  artifactId: string | null;
  sessionId: string | null;
  name: string | null;
  href: string | null;
  contentType: string | null;
  caption: string | null;
  text: string | null;
};

export function checkStatusLabel(status: TaskCheckStatus, kind: TaskCheckKind): string {
  if (status === "passed") return "Passed";
  if (status === "failed") return "Failed";
  if (status === "running") return "Checking";
  if (status === "changes_requested") return "Needs you";
  if (kind === "human") return "Needs you";
  return "Not checked yet";
}

export function howCheckedTitle(): string {
  return "How it was checked";
}

export function howCheckedRows(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function evidenceCheckRows(text: string | null | undefined): Array<{
  text: string;
  tone: "done" | "failed" | "plain";
}> {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line): Array<{ text: string; tone: "done" | "failed" | "plain" }> => {
      if (/^✓\s*/.test(line)) {
        return [{ text: line.replace(/^✓\s*/, ""), tone: "done" }];
      }
      if (/error|fail|refused|exited with code [1-9]|ERR_/i.test(line)) {
        return [{ text: line.replace(/^\$\s*/, ""), tone: "failed" }];
      }
      return [];
    });
}
