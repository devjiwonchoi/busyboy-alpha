import "server-only";

import { start } from "workflow/api";
import { runApprovedTaskWorkflow } from "@/workflows/run-task";
import { agentProviderName } from "../env";
import { executeApprovedTask } from "./worker";

export async function startApprovedTask(userId: string, taskId: string) {
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    await executeApprovedTask(userId, taskId);
    return;
  }
  try {
    await start(runApprovedTaskWorkflow, [userId, taskId]);
  } catch {
    await executeApprovedTask(userId, taskId);
  }
}
