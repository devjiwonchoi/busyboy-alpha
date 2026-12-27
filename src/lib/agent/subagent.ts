import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  getDefaultRepoUrl,
  getSandboxMaxSteps,
  getSandboxTimeoutMs,
  isSandboxEnabled,
} from "../env";
import { formatErrorForUser } from "../format-error";
import { syncProjectMemoryAtStepBoundary, writeProjectFinding } from "../memory";
import { assertWithinBudget, WORKER_CAPS } from "./caps";
import { getAgentProvider } from "./get-provider";
import { runTaskInSandbox, type SandboxRunInput } from "./sandbox-runner";
import type { CreateSandboxSession } from "./sandbox";
import { runAllowedTool } from "./tools";

export class UnapprovedTaskError extends Error {
  constructor(taskId: string, status: string) {
    super(`Task ${taskId} cannot execute while status is ${status}`);
    this.name = "UnapprovedTaskError";
  }
}

export type RunSubAgentOptions = {
  sandboxFactory?: CreateSandboxSession;
  runTaskInSandbox?: typeof runTaskInSandbox;
  generateTextFn?: SandboxRunInput["generateTextFn"];
  model?: SandboxRunInput["model"];
  githubToken?: string | null;
};

async function markTaskFailed(
  userId: string,
  taskId: string,
  error: unknown,
) {
  const db = createScopedDb(userId);
  const formatted = formatErrorForUser(error);
  await db.updateTask(taskId, { status: "failed", result: formatted.content });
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
}

async function runMockSubAgent(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) throw new Error("Task not found");

  const provider = getAgentProvider();
  const startedAt = Date.now();
  let tokens = task.tokensUsed;
  const steps = task.steps.slice(0, WORKER_CAPS.maxSteps);

  await db.insertTaskEvent({
    taskId,
    type: "started",
    payload: { steps: steps.length },
  });

  for (let index = task.currentStep; index < steps.length; index += 1) {
    const current = await db.getTask(taskId);
    if (!current || current.status !== "running") {
      throw new UnapprovedTaskError(taskId, current?.status ?? "missing");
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
  await db.updateTask(taskId, { status: "completed", result: summary });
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
}

async function runSandboxSubAgent(
  userId: string,
  taskId: string,
  options: RunSubAgentOptions,
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) throw new Error("Task not found");

  await db.insertTaskEvent({
    taskId,
    type: "started",
    payload: { mode: "sandbox", steps: task.steps.length },
  });

  const shared = await syncProjectMemoryAtStepBoundary(db, taskId);
  await db.insertTaskEvent({
    taskId,
    type: "step_boundary",
    payload: { index: 0, sharedMemories: shared, mode: "sandbox" },
  });

  const runner = options.runTaskInSandbox ?? runTaskInSandbox;
  const result = await runner({
    taskId,
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    projectMemory: shared,
    repoUrl: getDefaultRepoUrl(),
    timeoutMs: getSandboxTimeoutMs(),
    maxSteps: getSandboxMaxSteps(),
    sandboxFactory: options.sandboxFactory,
    generateTextFn: options.generateTextFn,
    model: options.model,
    githubToken: options.githubToken,
  });

  if (result.memoryNote) {
    await writeProjectFinding(db, task.projectId, result.memoryNote);
  }

  await db.updateTask(taskId, {
    currentStep: task.steps.length,
    status: "completed",
    result: result.output,
  });
  await db.insertTaskEvent({
    taskId,
    type: "step_completed",
    payload: {
      mode: "sandbox",
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
      prUrl: result.prUrl,
      memoryNote: result.memoryNote,
    },
  });
  await db.insertTaskEvent({
    taskId,
    type: "completed",
    payload: {
      result: result.output,
      prUrl: result.prUrl,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
    },
  });
  await db.insertMessage({
    role: "assistant",
    kind: "result",
    content: result.output,
    taskId,
    payload: {
      end_state: task.endState,
      result: result.output,
      prUrl: result.prUrl,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
      memoryNote: result.memoryNote,
    },
  });
  return result.output;
}

export async function runSubAgent(
  userId: string,
  taskId: string,
  options: RunSubAgentOptions = {},
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }
  if (task.status !== "approved" && task.status !== "running") {
    throw new UnapprovedTaskError(taskId, task.status);
  }
  if (task.status === "approved") {
    const started = await db.updateTask(taskId, { status: "running" });
    if (!started) throw new Error("Failed to start task");
  }

  const useSandbox = Boolean(options.sandboxFactory) || isSandboxEnabled();

  try {
    if (useSandbox) {
      return await runSandboxSubAgent(userId, taskId, options);
    }
    return await runMockSubAgent(userId, taskId);
  } catch (error) {
    await markTaskFailed(userId, taskId, error);
    throw error;
  }
}
