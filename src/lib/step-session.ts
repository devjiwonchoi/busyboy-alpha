import type { StepSessionEvent, StepSessionThread } from "@/lib/db/schema";
import type { PublicSessionArtifact } from "@/lib/step-session-view";

export type TaskEventRow = {
  type: string;
  payload: Record<string, unknown> | null;
  createdAt: Date;
};

export type AttachmentRow = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  purpose: string;
};

function asIndex(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function resolveStepIndex(
  task: { steps: string[] },
  stepId: string,
): number | null {
  const trimmed = stepId.trim();
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed);
    return index >= 0 && index < task.steps.length ? index : null;
  }
  const byTitle = task.steps.findIndex((step) => step === trimmed);
  return byTitle >= 0 ? byTitle : null;
}

function eventIndex(event: TaskEventRow): number | null {
  return asIndex(event.payload?.index);
}

function activityEvent(payload: Record<string, unknown> | null): StepSessionEvent | null {
  if (!payload) return null;
  const nested = payload.event;
  if (nested && typeof nested === "object") {
    return nested as StepSessionEvent;
  }
  return null;
}

export function buildStepSession(input: {
  task: {
    id: string;
    steps: string[];
    currentStep: number;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    headCommit: string | null;
  };
  stepIndex: number;
  events: TaskEventRow[];
  attachments: AttachmentRow[];
}) {
  const { task, stepIndex, events, attachments } = input;
  const stepEvents = events.filter((event) => eventIndex(event) === stepIndex);
  const threadEvents: StepSessionEvent[] = [];
  const artifactIds = new Set<string>();

  for (const event of stepEvents) {
    if (event.type === "step_activity") {
      const activity = activityEvent(event.payload);
      if (!activity) continue;
      threadEvents.push(activity);
      if (activity.type === "artifact") {
        for (const id of activity.artifactIds) artifactIds.add(id);
      }
      if (activity.type === "file") artifactIds.add(activity.artifactId);
      continue;
    }
    if (event.type === "step_completed") {
      const summary = asString(event.payload?.summary);
      if (summary) {
        threadEvents.push({ type: "message", role: "assistant", content: summary });
      }
    }
  }

  const completed = [...stepEvents]
    .reverse()
    .find((event) => event.type === "step_completed");
  const running =
    task.currentStep === stepIndex &&
    !completed &&
    (task.status === "in_progress" ||
      task.status === "recovering" ||
      task.status === "needs_you");
  const started =
    stepEvents[0]?.createdAt ??
    events.find((event) => event.type === "started")?.createdAt ??
    task.createdAt;
  const artifacts: PublicSessionArtifact[] = attachments
    .filter((row) => artifactIds.has(row.id))
    .map((row, index) => ({
      id: row.id,
      type: row.purpose === "screenshot" || row.contentType.startsWith("image/")
        ? "screenshot"
        : "file",
      name: row.filename,
      size: row.sizeBytes,
      contentType: row.contentType,
      threadRef: { kind: "file", index },
      href: `/api/attachments/${encodeURIComponent(row.id)}`,
    }));

  const commit = [...threadEvents].reverse().find((event) => event.type === "commit");
  const thread: StepSessionThread = {
    messages: threadEvents
      .filter((event): event is Extract<StepSessionEvent, { type: "message" }> => event.type === "message")
      .map((event) => ({ role: event.role, content: event.content })),
    toolCalls: [],
    commands: threadEvents
      .filter((event): event is Extract<StepSessionEvent, { type: "command" }> => event.type === "command")
      .map((event) => ({
        command: event.command,
        output: event.output,
        exitCode: event.exitCode,
      })),
    fileEdits: threadEvents
      .filter((event): event is Extract<StepSessionEvent, { type: "edit" }> => event.type === "edit")
      .map((event) => ({
        path: event.path,
        additions: event.additions,
        deletions: event.deletions,
      })),
    commitSha: commit && commit.type === "commit" ? commit.sha : task.headCommit,
    commitMessage: commit && commit.type === "commit" ? commit.message : null,
    events: threadEvents,
  };

  return {
    id: String(stepIndex),
    runnerKind: "cloud",
    cli: null,
    resumeCommand: null,
    thread,
    commitSha: thread.commitSha,
    commitMessage: thread.commitMessage,
    status: running
      ? "running"
      : task.status === "failed" && task.currentStep === stepIndex
        ? "failed"
        : "done",
    stepIndex,
    stepTitle: task.steps[stepIndex] ?? null,
    startedAt: started.toISOString(),
    finishedAt: running ? null : (completed?.createdAt ?? task.updatedAt).toISOString(),
    artifacts,
  };
}
