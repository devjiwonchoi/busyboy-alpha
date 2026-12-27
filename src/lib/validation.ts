import { z } from "zod";

export const postMessageSchema = z.object({
  content: z.string().trim().min(1).max(8000),
});

export const confirmSchema = z.object({
  action: z.enum(["approve", "edit", "hold"]),
  endState: z.string().trim().min(1).max(4000).optional(),
  steps: z.array(z.string().trim().min(1)).max(12).optional(),
  intention: z.string().trim().min(1).max(4000).optional(),
});
