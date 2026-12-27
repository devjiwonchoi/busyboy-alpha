import "server-only";

import { z } from "zod";

export const classificationSchema = z.object({
  kind: z.enum(["new_task", "supplement_active_task", "confirm_response", "chat"]),
  confirmAction: z.enum(["approve", "edit", "hold"]).optional(),
  reply: z.string().optional(),
});

export const decompositionSchema = z.object({
  intention: z.string(),
  end_state: z.string(),
  steps: z.array(z.string()).min(1),
  priority: z.number().int().min(1).max(5),
  projectName: z.string().optional(),
});

export const stepResultSchema = z.object({
  summary: z.string(),
  finding: z.string().optional(),
  done: z.boolean(),
  tokens: z.number().int().nonnegative().default(0),
});

export type Classification = z.infer<typeof classificationSchema>;
export type Decomposition = z.infer<typeof decompositionSchema>;
export type StepResult = z.infer<typeof stepResultSchema>;

export type AgentProvider = {
  classify(input: {
    message: string;
    activeTasks: { id: string; intention: string; status: string }[];
    awaiting: { id: string; intention: string }[];
  }): Promise<Classification>;
  decompose(input: { message: string; memories: string[] }): Promise<Decomposition>;
  chat(input: { message: string; memories: string[] }): Promise<string>;
  runStep(input: {
    intention: string;
    endState: string;
    step: string;
    stepIndex: number;
    totalSteps: number;
    memories: string[];
  }): Promise<StepResult>;
  compact(input: { transcript: string }): Promise<string>;
};
