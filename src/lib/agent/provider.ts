import "server-only";

import { z } from "zod";
import { normalizeShortTitle } from "../short-title";
import { TASK_PRIORITIES, type TaskPriority } from "../task-model";

// OpenAI strict structured outputs require every property in `required`.
// Optional values are expressed as nullable so Gateway structured outputs accept the schema.
export const classificationSchema = z.object({
  kind: z.enum([
    "new_task",
    "supplement_active_task",
    "confirm_response",
    "revise_task",
    "task_status",
    "chat",
  ]),
  confirmAction: z.enum(["approve", "edit", "hold"]).nullable(),
  reply: z.string().nullable(),
  targetTaskId: z.string().nullable(),
});

export const decompositionSchema = z.object({
  intention: z.string(),
  short_title: z.string().nullable(),
  end_state: z.string(),
  steps: z.array(z.string()).min(1),
  priority: z.enum(TASK_PRIORITIES),
  projectName: z.string().nullable(),
});

export const stepResultSchema = z.object({
  summary: z.string(),
  finding: z.string().nullable(),
  done: z.boolean(),
  tokens: z.number().int().nonnegative(),
});

export type RecentMessage = {
  id?: string;
  role: string;
  kind: string;
  content: string;
  taskId: string | null;
  tainted?: boolean;
};

export type ProviderAttachment = {
  id: string;
  filename: string;
  contentType: string;
  kind: "image" | "pdf" | "text";
  bytes: Uint8Array;
  text?: string;
};

export type TaskSummary = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  refNumber?: number;
};

export type TaskRevision = {
  intention: string;
  endState: string;
  steps: string[];
  priority: TaskPriority;
};

export type Classification = {
  kind: z.infer<typeof classificationSchema>["kind"];
  confirmAction?: "approve" | "edit" | "hold";
  reply?: string;
  targetTaskId?: string;
};
export type Decomposition = {
  intention: string;
  short_title: string;
  end_state: string;
  steps: string[];
  priority: TaskPriority;
  projectName?: string;
};
export type StepResult = {
  summary: string;
  finding?: string;
  done: boolean;
  tokens: number;
};

export function normalizeClassification(
  value: z.infer<typeof classificationSchema>,
): Classification {
  return {
    kind: value.kind,
    confirmAction: value.confirmAction ?? undefined,
    reply: value.reply ?? undefined,
    targetTaskId: value.targetTaskId ?? undefined,
  };
}

export function normalizeDecomposition(
  value: z.infer<typeof decompositionSchema>,
): Decomposition {
  return {
    intention: value.intention,
    short_title: normalizeShortTitle(value.short_title ?? undefined, {
      intention: value.intention,
      endState: value.end_state,
    }),
    end_state: value.end_state,
    steps: value.steps,
    priority: value.priority,
    projectName: value.projectName ?? undefined,
  };
}

export function normalizeStepResult(
  value: z.infer<typeof stepResultSchema>,
): StepResult {
  return {
    summary: value.summary,
    finding: value.finding ?? undefined,
    done: value.done,
    tokens: value.tokens,
  };
}

export type AgentProvider = {
  classify(input: {
    message: string;
    activeTasks: TaskSummary[];
    awaiting: TaskSummary[];
    editingTasks: TaskSummary[];
    otherTasks?: TaskSummary[];
    recentMessages: RecentMessage[];
    attachments?: ProviderAttachment[];
  }): Promise<Classification>;
  decompose(input: {
    message: string;
    memories: string[];
    recentMessages: RecentMessage[];
    revision?: TaskRevision | null;
    attachments?: ProviderAttachment[];
  }): Promise<Decomposition>;
  chat(input: {
    message: string;
    memories: string[];
    recentMessages: RecentMessage[];
    attachments?: ProviderAttachment[];
  }): Promise<string>;
  runStep(input: {
    intention: string;
    endState: string;
    step: string;
    stepIndex: number;
    totalSteps: number;
    memories: string[];
    taskId?: string;
    userId?: string;
  }): Promise<StepResult>;
  compact(input: { transcript: string }): Promise<string>;
};
