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
  const { createScopedDb } = await import("../db/scoped");
  const current = await createScopedDb(userId).getTask(taskId);
  if (!current || current.status !== "in_progress") {
    return;
  }
  try {
    if (agentProviderName() === "mock" || process.env.VITEST === "true") {
      await executeApprovedTask(userId, taskId);
      return;
    }
    try {
      const run = await start(runApprovedTaskWorkflow, [userId, taskId]);
      const runId =
        run && typeof run === "object" && "runId" in run && typeof run.runId === "string"
          ? run.runId
          : null;
      if (runId) {
        const { createScopedDb } = await import("../db/scoped");
        await createScopedDb(userId).updateTask(taskId, { workflowRunId: runId });
      }
    } catch {
      await executeApprovedTask(userId, taskId);
    }
  } catch (error) {
    const { isTaskStoppedError } = await import("../runner");
    if (isTaskStoppedError(error)) {
      return;
    }
    await failIfStillRunning(userId, taskId, error);
    throw error;
  }
}
