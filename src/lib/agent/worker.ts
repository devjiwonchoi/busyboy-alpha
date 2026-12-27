import "server-only";

import { createScopedDb } from "../db/scoped";
import { formatErrorForUser } from "../format-error";
import { completeTaskAndFanOut } from "../task-updates";
import { getAgentProvider } from "./get-provider";
import { assertWithinBudget, WORKER_CAPS } from "./caps";
import { runAllowedTool } from "./tools";
import { syncProjectMemoryAtStepBoundary } from "../memory";

export class UnapprovedTaskError extends Error {
  constructor(taskId: string, status: string) {
    super(`Task ${taskId} cannot execute while status is ${status}`);
    this.name = "UnapprovedTaskError";
  }
}

export async function executeApprovedTask(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }
  if (task.status !== "in_progress") {
    throw new UnapprovedTaskError(taskId, task.status);
  }

  const provider = getAgentProvider();
  const startedAt = Date.now();
  let tokens = task.tokensUsed;
  const steps = task.steps.slice(0, WORKER_CAPS.maxSteps);

  await db.insertTaskEvent({
    taskId,
    type: "started",
    payload: { steps: steps.length },
  });

  try {
    for (let index = task.currentStep; index < steps.length; index += 1) {
      const current = await db.getTask(taskId);
      if (!current) {
        throw new UnapprovedTaskError(taskId, "missing");
      }
      if (current.status === "done" || current.status === "canceled") {
        return current.result ?? "";
      }
      if (current.status !== "in_progress") {
        throw new UnapprovedTaskError(taskId, current.status);
      }

      assertWithinBudget({ steps: index + 1, tokens, startedAt });

      const shared = await syncProjectMemoryAtStepBoundary(db, taskId);
      await db.insertTaskEvent({
        taskId,
        type: "step_boundary",
        payload: { index, sharedMemories: shared },
      });

      const globalMemories = (await db.listMemories("global")).map((row) => row.content);
      const result = await provider.runStep({
        intention: current.intention,
        endState: current.endState,
        step: steps[index] ?? "",
        stepIndex: index,
        totalSteps: steps.length,
        memories: [...globalMemories, ...shared],
      });
      tokens += result.tokens;
      assertWithinBudget({ steps: index + 1, tokens, startedAt });

      if (result.finding) {
        await runAllowedTool(db, "record_finding", {
          projectId: current.projectId,
          content: result.finding,
        });
      }

      await db.updateTask(taskId, {
        currentStep: index + 1,
        tokensUsed: tokens,
      });
      await db.insertTaskEvent({
        taskId,
        type: "step_completed",
        payload: { index, summary: result.summary },
      });
    }

    const finished = await db.getTask(taskId);
    const summary = `Done. ${finished?.endState ?? ""}`.trim();
    await completeTaskAndFanOut(userId, taskId, summary);
    await db.insertTaskEvent({
      taskId,
      type: "completed",
      payload: { result: summary },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: summary,
      taskId,
      payload: {
        end_state: finished?.endState,
        result: summary,
      },
    });
    return summary;
  } catch (error) {
    const formatted = formatErrorForUser(error);
    await db.updateTask(taskId, { status: "canceled", result: formatted.content });
    await db.insertTaskEvent({
      taskId,
      type: "failed",
      payload: {
        error: formatted.content,
        errorName: formatted.errorName,
        statusCode: formatted.statusCode ?? null,
      },
    });
    try {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: formatted.content,
        taskId,
        payload: {
          errorName: formatted.errorName,
          statusCode: formatted.statusCode ?? null,
          message: formatted.message,
        },
      });
    } catch (insertError) {
      console.error("[busyboy] Failed to write worker error reply", insertError);
    }
    throw error;
  }
}
