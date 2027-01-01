import "server-only";

import { createScopedDb } from "@/lib/db/scoped";
import type { TaskCheckEvidenceRef } from "@/lib/db/schema";
import { publicStepSession } from "@/lib/runner/step-session";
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
      const artifact = await db.getTaskStepArtifact(item.artifactId);
      if (!artifact || artifact.taskId !== check.taskId) continue;
      const sessionId = artifact.sessionId ?? item.sessionId ?? check.sessionId;
      evidence.push({
        kind: item.kind,
        artifactId: artifact.id,
        sessionId,
        name: artifact.name,
        href: sessionId
          ? `/api/tasks/${encodeURIComponent(check.taskId)}/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(artifact.id)}`
          : null,
        contentType: artifact.contentType,
        caption: item.caption ?? artifact.name,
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

  let session = null;
  if (check.sessionId) {
    const row = await db.getTaskStepSession(check.sessionId);
    if (row && row.taskId === check.taskId) {
      const artifacts = await db.listTaskStepArtifacts(row.id);
      session = publicStepSession(row, artifacts);
    }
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

export async function resolveTaskStepSession(
  db: ReturnType<typeof createScopedDb>,
  task: { id: string; steps: string[]; currentStep: number; status: string },
  stepId: string,
) {
  const trimmed = stepId.trim();
  const byId = await db.getTaskStepSession(trimmed);
  if (byId && byId.taskId === task.id) return byId;

  const sessions = await db.listTaskStepSessions(task.id);
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed);
    const matches = sessions.filter((session) => session.stepIndex === index);
    if (matches.length > 0) return matches.at(-1) ?? null;
    if (index >= 0 && index < task.steps.length) {
      const title = task.steps[index];
      const byTitle = sessions.filter((session) => session.stepTitle === title);
      if (byTitle.length > 0) return byTitle.at(-1) ?? null;
    }
  }

  const byTitle = sessions.filter((session) => session.stepTitle === trimmed);
  if (byTitle.length > 0) return byTitle.at(-1) ?? null;
  return sessions.find((session) => session.id === trimmed) ?? null;
}
