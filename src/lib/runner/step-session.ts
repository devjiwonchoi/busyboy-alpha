import "server-only";

import { createScopedDb } from "../db/scoped";
import type {
  StepSessionArtifactKind,
  StepSessionThread,
  StepSessionThreadRef,
  TaskStepSessionStatus,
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

function emptyThread(): StepSessionThread {
  return {
    messages: [],
    toolCalls: [],
    commands: [],
    fileEdits: [],
    commitSha: null,
  };
}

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

async function storeArtifacts(input: {
  userId: string;
  taskId: string;
  sessionId: string;
  jobId?: string | null;
  artifacts?: StepSessionArtifactBytes[];
}) {
  const db = createScopedDb(input.userId);
  if (input.jobId) {
    await db.attachRunnerJobArtifacts(input.jobId, input.sessionId);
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
      sessionId: input.sessionId,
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
}

export async function startStepSession(input: {
  userId: string;
  taskId: string;
  attempt: number;
  runnerId: string;
  runnerKind: "local" | "cloud";
  cli?: string | null;
  cliSessionId?: string | null;
  stepIndex?: number | null;
  stepTitle?: string | null;
  jobId?: string | null;
}) {
  const db = createScopedDb(input.userId);
  const existing = await db.findRunningTaskStepSession({
    taskId: input.taskId,
    attempt: input.attempt,
    stepIndex: input.stepIndex,
  });
  if (existing) return existing;
  const session = await db.insertTaskStepSession({
    id: newId(),
    taskId: input.taskId,
    attempt: input.attempt,
    runnerId: input.runnerId,
    runnerKind: input.runnerKind,
    cli: input.cli ?? null,
    cliSessionId: input.cliSessionId ?? null,
    resumeCommand: resumeCommandFor(input.cli ?? null, input.cliSessionId ?? null),
    thread: emptyThread(),
    commitSha: null,
    jobId: input.jobId ?? null,
    stepIndex: input.stepIndex ?? null,
    stepTitle: input.stepTitle ?? null,
    status: "running",
    startedAt: new Date(),
    finishedAt: null,
  });
  if (!session) throw new Error("Could not start the step session.");
  return session;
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
  stepIndex?: number | null;
  stepTitle?: string | null;
  status?: TaskStepSessionStatus;
  commitMessage?: string | null;
}) {
  const db = createScopedDb(input.userId);
  const thread = redactThread({
    ...input.thread,
    commitSha: input.commitSha ?? input.thread.commitSha,
    commitMessage: input.commitMessage ?? input.thread.commitMessage ?? null,
  });
  const running = await db.findRunningTaskStepSession({
    taskId: input.taskId,
    attempt: input.attempt,
    stepIndex: input.stepIndex,
  });
  const finishedAt = new Date();
  const session = running
    ? await db.updateTaskStepSession(running.id, {
        runnerId: input.runnerId,
        runnerKind: input.runnerKind,
        cli: input.cli ?? running.cli,
        cliSessionId: input.cliSessionId ?? running.cliSessionId,
        resumeCommand: resumeCommandFor(
          input.cli ?? running.cli,
          input.cliSessionId ?? running.cliSessionId,
        ),
        thread,
        commitSha: thread.commitSha,
        jobId: input.jobId ?? running.jobId,
        stepIndex: input.stepIndex ?? running.stepIndex,
        stepTitle: input.stepTitle ?? running.stepTitle,
        status: input.status ?? "done",
        finishedAt,
        commitMessage: thread.commitMessage ?? null,
      })
    : await db.insertTaskStepSession({
        id: newId(),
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
        stepIndex: input.stepIndex ?? null,
        stepTitle: input.stepTitle ?? null,
        status: input.status ?? "done",
        startedAt: finishedAt,
        finishedAt,
        commitMessage: thread.commitMessage ?? null,
      });
  if (!session) throw new Error("Could not store the step session.");

  await storeArtifacts({
    userId: input.userId,
    taskId: input.taskId,
    sessionId: session.id,
    jobId: input.jobId,
    artifacts: input.artifacts,
  });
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
    stepIndex?: number | null;
    stepTitle?: string | null;
    status?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
    commitMessage?: string | null;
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
    stepIndex: session.stepIndex ?? null,
    stepTitle: session.stepTitle ?? null,
    status: session.status ?? "done",
    startedAt: (session.startedAt ?? session.createdAt).toISOString(),
    finishedAt: session.finishedAt ? session.finishedAt.toISOString() : null,
    commitMessage: session.commitMessage ?? session.thread.commitMessage ?? null,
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
