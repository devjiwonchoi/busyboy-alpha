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
  if (status === "running") return "Checking again…";
  if (status === "changes_requested") return "Changes requested";
  if (kind === "human") return "Not checked yet";
  return "Not checked yet";
}

export function howCheckedTitle(kind: TaskCheckKind, status: TaskCheckStatus): string {
  if (kind === "human" && status !== "passed") return "How to check";
  return "How it was checked";
}
