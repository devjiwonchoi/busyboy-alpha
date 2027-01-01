import "server-only";

import { createScopedDb } from "../db/scoped";
import type {
  StepSessionArtifactKind,
  StepSessionThread,
  StepSessionThreadRef,
} from "../db/schema";
import { newId } from "../ids";
import { attachmentStorageKey, putAttachmentBytes } from "../attachments/storage";
import { sanitizeAttachmentFilename } from "../attachments/validate";
import { resumeCommandFor } from "./cli-session";
import {
  collectRunnerSecrets,
  redactArtifactBytes,
  redactSessionThread,
} from "./redact-session";

export const MAX_STEP_ARTIFACT_BYTES = 10 * 1024 * 1024;

export type StepSessionArtifactBytes = {
  name: string;
  contentType: string;
  kind: StepSessionArtifactKind;
  threadRef: StepSessionThreadRef;
  bytes: Buffer;
};

function redactThread(thread: StepSessionThread): StepSessionThread {
  const redacted = redactSessionThread(thread, collectRunnerSecrets(process.env));
  return {
    ...redacted,
    messages: redacted.messages.map((message) => ({
      ...message,
      content: message.content.slice(0, 20_000),
    })),
    commands: redacted.commands.map((command) => ({
      ...command,
      command: command.command.slice(0, 4_000),
      output: command.output.slice(0, 20_000),
    })),
  };
}

export async function persistStepSession(input: {
  userId: string;
  taskId: string;
  attempt: number;
  runnerId: string;
  runnerKind: "local" | "cloud";
  cli?: string | null;
  cliSessionId?: string | null;
  thread: StepSessionThread;
  commitSha?: string | null;
  jobId?: string | null;
  artifacts?: StepSessionArtifactBytes[];
}) {
  const db = createScopedDb(input.userId);
  const sessionId = newId();
  const thread = redactThread({
    ...input.thread,
    commitSha: input.commitSha ?? input.thread.commitSha,
  });
  const session = await db.insertTaskStepSession({
    id: sessionId,
    taskId: input.taskId,
    attempt: input.attempt,
    runnerId: input.runnerId,
    runnerKind: input.runnerKind,
    cli: input.cli ?? null,
    cliSessionId: input.cliSessionId ?? null,
    resumeCommand: resumeCommandFor(input.cli ?? null, input.cliSessionId ?? null),
    thread,
    commitSha: thread.commitSha,
    jobId: input.jobId ?? null,
  });
  if (!session) throw new Error("Could not store the step session.");

  if (input.jobId) {
    await db.attachRunnerJobArtifacts(input.jobId, session.id);
  }

  for (const artifact of input.artifacts ?? []) {
    if (artifact.bytes.byteLength === 0 || artifact.bytes.byteLength > MAX_STEP_ARTIFACT_BYTES) {
      continue;
    }
    const artifactId = newId();
    const storageKey = attachmentStorageKey(input.userId, artifactId);
    const bytes = redactArtifactBytes(
      artifact.bytes,
      artifact.contentType,
      collectRunnerSecrets(process.env),
    );
    await putAttachmentBytes(storageKey, bytes, artifact.contentType);
    await db.insertTaskStepArtifact({
      id: artifactId,
      sessionId: session.id,
      taskId: input.taskId,
      jobId: input.jobId ?? null,
      name: sanitizeAttachmentFilename(artifact.name),
      contentType: artifact.contentType,
      sizeBytes: bytes.byteLength,
      kind: artifact.kind,
      threadRef: artifact.threadRef,
      storageKey,
    });
  }
  return session;
}

export function publicStepSession(
  session: {
    id: string;
    taskId: string;
    attempt: number;
    runnerId: string;
    runnerKind: string;
    cli: string | null;
    cliSessionId: string | null;
    resumeCommand: string | null;
    thread: StepSessionThread;
    commitSha: string | null;
    createdAt: Date;
  },
  artifacts: Array<{
    id: string;
    name: string;
    contentType: string;
    sizeBytes: number;
    kind: string;
    threadRef: StepSessionThreadRef;
  }>,
) {
  return {
    id: session.id,
    taskId: session.taskId,
    attempt: session.attempt,
    runnerId: session.runnerId,
    runnerKind: session.runnerKind,
    cli: session.cli,
    cliSessionId: session.cliSessionId,
    resumeCommand: session.resumeCommand,
    thread: session.thread,
    commitSha: session.commitSha,
    createdAt: session.createdAt.toISOString(),
    artifacts: artifacts.map((artifact) => ({
      id: artifact.id,
      type: artifact.kind,
      name: artifact.name,
      size: artifact.sizeBytes,
      contentType: artifact.contentType,
      threadRef: artifact.threadRef,
      href: `/api/tasks/${encodeURIComponent(session.taskId)}/sessions/${encodeURIComponent(session.id)}/artifacts/${encodeURIComponent(artifact.id)}`,
    })),
  };
}
