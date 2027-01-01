import type { PublicAttachment } from "../attachments/limits";
import type { StructuredTaskResult } from "../task-result";
import type { PublicWebRetrieval } from "../agent/web-tools";
import type { ScreenshotEvidence } from "../agent/sandbox-preview";
import type { RunnerCapabilities, RunnerKind } from "../db/schema";

export type { RunnerCapabilities, RunnerKind };

export type TaskCheckpoint = {
  branch: string | null;
  commit: string | null;
};

export type TaskStepAttachment = {
  id: string;
  filename: string;
  bytes: Buffer;
  contentType?: string;
};

export type TaskStepContext = {
  projectMemory: string[];
  typedRequest?: string;
  retrieval?: PublicWebRetrieval;
  attachments?: TaskStepAttachment[];
  ciLogs?: string;
  repoUrl?: string;
  repoFullName?: string | null;
  reuseExisting?: boolean;
  prNumber?: number | null;
};

export type TaskRunnerEvent = {
  type: string;
  payload?: Record<string, unknown>;
};

export type TaskStepInput = {
  userId: string;
  taskId: string;
  intention: string;
  endState: string;
  steps: string[];
  context: TaskStepContext;
  checkpoint: TaskCheckpoint;
  onEvent?: (event: TaskRunnerEvent) => void | Promise<void>;
};

export type TaskStepResult = {
  output: string;
  detail: string;
  memoryNote: string;
  changedFiles: string[];
  commandsRun: string[];
  diffStat: string;
  prUrl: string | null;
  prNote: string | null;
  branch: string | null;
  commit: string | null;
  structured: StructuredTaskResult;
  screenshots: ScreenshotEvidence[];
  screenshotAttachments: PublicAttachment[];
};

export interface TaskRunner {
  readonly id: string;
  readonly kind: RunnerKind;
  runStep(input: TaskStepInput): Promise<TaskStepResult>;
}

export type RunnerRecord = {
  id: string;
  userId: string;
  kind: RunnerKind;
  name: string;
  lastHeartbeatAt: Date | null;
  capabilities: RunnerCapabilities;
};

export const TASK_LEASE_TTL_MS = 60_000;
export const TASK_LEASE_RENEW_MS = 20_000;
export const LOCAL_RUNNER_HEARTBEAT_FRESH_MS = 45_000;
export const RUNNER_WAIT_POLL_MS = 5_000;
export const RUNNER_WAIT_POLL_TEST_MS = 25;

export function cloudRunnerId(userId: string): string {
  return `cloud:${userId}`;
}
