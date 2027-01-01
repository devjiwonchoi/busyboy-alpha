import "server-only";

import { createScopedDb } from "@/lib/db/scoped";
import type { TaskCheckEvidenceRef } from "@/lib/db/schema";
import type { PublicCheckEvidence } from "@/lib/task-check-view";

export async function publicTaskCheck(
  db: ReturnType<typeof createScopedDb>,
  check: {
    id: string;
    taskId: string;
    text: string;
    kind: string;
    status: string;
    checkedAt: Date | null;
    howChecked: string | null;
    failure: string | null;
    evidence: TaskCheckEvidenceRef[] | null;
    sessionId: string | null;
    stepId: string | null;
    editRequest: string | null;
  },
) {
  const evidence: PublicCheckEvidence[] = [];
  for (const item of check.evidence ?? []) {
    if (item.artifactId) {
      const artifact = await db.getAttachment(item.artifactId);
      if (!artifact || artifact.taskId !== check.taskId) continue;
      evidence.push({
        kind: item.kind,
        artifactId: artifact.id,
        sessionId: item.sessionId ?? check.sessionId,
        name: artifact.filename,
        href: `/api/attachments/${encodeURIComponent(artifact.id)}`,
        contentType: artifact.contentType,
        caption: item.caption ?? artifact.filename,
        text: item.text ?? null,
      });
      continue;
    }
    evidence.push({
      kind: item.kind,
      artifactId: null,
      sessionId: item.sessionId ?? check.sessionId,
      name: null,
      href: null,
      contentType: item.kind === "output" || item.kind === "log" ? "text/plain" : null,
      caption: item.caption ?? null,
      text: item.text ?? null,
    });
  }

  let session: { stepTitle: string | null } | null = null;
  if (check.stepId) {
    const task = await db.getTask(check.taskId);
    const index = Number(check.stepId);
    session = {
      stepTitle:
        task && Number.isInteger(index) ? (task.steps[index] ?? null) : check.stepId,
    };
  }

  return {
    id: check.id,
    taskId: check.taskId,
    text: check.text,
    kind: check.kind,
    status: check.status,
    checkedAt: check.checkedAt ? check.checkedAt.toISOString() : null,
    howChecked: check.howChecked,
    failure: check.failure,
    evidence,
    sessionId: check.sessionId,
    stepId: check.stepId,
    editRequest: check.editRequest,
    session,
  };
}
