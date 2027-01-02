import { z } from "zod";
import { TASK_PRIORITIES, TASK_STATUSES } from "./task-model";

export const postMessageSchema = z
  .object({
    content: z.string().trim().max(8000).optional().default(""),
    attachmentIds: z.array(z.string().trim().min(1).max(80)).max(8).optional().default([]),
    replyToMessageId: z.string().trim().min(1).max(80).optional(),
  })
  .refine(
    (value) => value.content.length > 0 || value.attachmentIds.length > 0,
    { message: "Message is empty" },
  );

export const confirmSchema = z.object({
  action: z.enum(["approve", "edit", "hold"]),
  endState: z.string().trim().min(1).max(4000).optional(),
  steps: z.array(z.string().trim().min(1)).max(12).optional(),
  intention: z.string().trim().min(1).max(4000).optional(),
  reviewHash: z.string().trim().min(1).max(128).optional(),
});

export const MODEL_ID_PATTERN = /^[a-z0-9._-]+\/[a-z0-9._:-]+$/;
export const MODEL_ID_MAX_CHARS = 120;

export const modelIdSchema = z
  .string()
  .trim()
  .min(3)
  .max(MODEL_ID_MAX_CHARS)
  .regex(MODEL_ID_PATTERN);

export const AI_GATEWAY_API_KEY_MAX_CHARS = 256;

export const aiGatewayApiKeySchema = z.union([
  z.string().max(AI_GATEWAY_API_KEY_MAX_CHARS),
  z.null(),
]);

const difficultyTierModelSchema = z.union([
  modelIdSchema,
  z.literal("auto"),
  z.null(),
]);

export const difficultyModelsSchema = z.object({
  light: difficultyTierModelSchema.optional(),
  standard: difficultyTierModelSchema.optional(),
  advanced: difficultyTierModelSchema.optional(),
  frontier: difficultyTierModelSchema.optional(),
});

export const patchSettingsSchema = z
  .object({
    mainModel: z.union([modelIdSchema, z.null()]).optional(),
    workerModel: z.union([modelIdSchema, z.null()]).optional(),
    aiGatewayApiKey: aiGatewayApiKeySchema.optional(),
    difficultyModels: difficultyModelsSchema.optional(),
  })
  .refine(
    (value) =>
      value.mainModel !== undefined ||
      value.workerModel !== undefined ||
      value.aiGatewayApiKey !== undefined ||
      value.difficultyModels !== undefined,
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
