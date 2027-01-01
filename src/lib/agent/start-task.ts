import "server-only";

import { start } from "workflow/api";
import { runApprovedTaskWorkflow } from "@/workflows/run-task";
import { agentProviderName } from "../env";
import { executeApprovedTask } from "./worker";

async function failIfStillRunning(userId: string, taskId: string, error: unknown) {
  const { failRunningTask } = await import("./subagent");
  await failRunningTask(userId, taskId, error);
}

export async function startApprovedTask(userId: string, taskId: string) {
  try {
    if (agentProviderName() === "mock" || process.env.VITEST === "true") {
      await executeApprovedTask(userId, taskId);
      return;
    }
    try {
      await start(runApprovedTaskWorkflow, [userId, taskId]);
    } catch {
      await executeApprovedTask(userId, taskId);
    }
  } catch (error) {
    await failIfStillRunning(userId, taskId, error);
    throw error;
  }
}
