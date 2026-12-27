import { z } from "zod";
import { TASK_PRIORITIES, TASK_STATUSES } from "./task-model";

export const postMessageSchema = z.object({
  content: z.string().trim().min(1).max(8000),
});

export const confirmSchema = z.object({
  action: z.enum(["approve", "edit", "hold"]),
  endState: z.string().trim().min(1).max(4000).optional(),
  steps: z.array(z.string().trim().min(1)).max(12).optional(),
  intention: z.string().trim().min(1).max(4000).optional(),
});

export const MODEL_ID_PATTERN = /^[a-z0-9._-]+\/[a-z0-9._:-]+$/;
export const MODEL_ID_MAX_CHARS = 120;

export const modelIdSchema = z
  .string()
  .trim()
  .min(3)
  .max(MODEL_ID_MAX_CHARS)
  .regex(MODEL_ID_PATTERN);

export const patchSettingsSchema = z
  .object({
    mainModel: z.union([modelIdSchema, z.null()]).optional(),
    workerModel: z.union([modelIdSchema, z.null()]).optional(),
  })
  .refine(
    (value) => value.mainModel !== undefined || value.workerModel !== undefined,
    { message: "No updates provided" },
  );

export const patchTaskSchema = z
  .object({
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    parentTaskId: z.string().trim().min(1).nullable().optional(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.priority !== undefined ||
      value.parentTaskId !== undefined,
    { message: "No updates provided" },
  );
