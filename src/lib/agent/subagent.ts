import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  assertOwnedStorageKey,
  getAttachmentBytes,
} from "../attachments/storage";
import {
  getDefaultRepoUrl,
  getSandboxMaxSteps,
  getSandboxTimeoutMs,
  isSandboxEnabled,
} from "../env";
import {
  extractGithubRepoFullName,
  githubHttpsRepoUrl,
  parseGithubRepoFullName,
} from "./sandbox-security";
import { unmetSandboxEndState } from "./task-end-state";
import { formatErrorForUser } from "../format-error";
import { syncProjectMemoryAtStepBoundary, writeProjectFinding } from "../memory";
import { completeTaskAndFanOut } from "../task-updates";
import { assertWithinBudget, WORKER_CAPS } from "./caps";
import { getAgentProvider } from "./get-provider";
import { runWithUserModels } from "./model-context";
import { runTaskInSandbox, type SandboxRunInput } from "./sandbox-runner";
import type { CreateSandboxSession } from "./sandbox";
import { runAllowedTool } from "./tools";
import { runWithUsageContext } from "../usage-context";
import {
  composeChatTaskResult,
  composeTaskDetailResult,
} from "../task-result";
import { FORCE_PR_RESULT_INTENTION } from "./mock-provider";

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
  fetchFn?: typeof fetch;
};

function isStoppedStatus(status: string) {
  return status === "done" || status === "canceled" || status === "todo";
}

async function readRunningTask(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
) {
  const current = await db.getTask(taskId);
  if (!current) {
    throw new UnapprovedTaskError(taskId, "missing");
  }
  if (isStoppedStatus(current.status)) {
    return { stopped: true as const, task: current };
  }
  if (current.status !== "in_progress") {
    throw new UnapprovedTaskError(taskId, current.status);
  }
  return { stopped: false as const, task: current };
}

async function markTaskFailed(
  userId: string,
  taskId: string,
  error: unknown,
) {
  const db = createScopedDb(userId);
  const current = await db.getTask(taskId);
  // A hold, cancel, or completion can land while the worker is still in a step.
  // Do not rewrite that terminal/held state back to Needs You.
  if (!current || current.status !== "in_progress") {
    return;
  }
  const formatted = formatErrorForUser(error);
  await db.updateTask(taskId, { status: "needs_you", result: formatted.content });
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
    const running = await readRunningTask(db, taskId);
    if (running.stopped) {
      return running.task.result ?? "";
    }
    const current = running.task;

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
    const afterStep = await readRunningTask(db, taskId);
    if (afterStep.stopped) {
      return afterStep.task.result ?? "";
    }
    const recorded = afterStep.task;
    tokens = Math.max(tokens + result.tokens, recorded.tokensUsed ?? 0);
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

  const finishedState = await readRunningTask(db, taskId);
  if (finishedState.stopped) {
    return finishedState.task.result ?? "";
  }
  const finished = finishedState.task;
  const prUrl = finished?.intention.includes(FORCE_PR_RESULT_INTENTION)
    ? "https://github.com/devjiwonchoi/busyboy-alpha/pull/22"
    : null;
  const summary = composeChatTaskResult({
    narrative: `Done. ${finished?.endState ?? ""}`.trim(),
    fallbackOutcome: "Done.",
    prUrl,
  });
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
      prUrl,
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
  const repoFullName =
    task.repoFullName?.trim() ||
    extractGithubRepoFullName(
      [task.intention, task.endState, ...task.steps].join("\n"),
    );
  const repoUrl = repoFullName
    ? githubHttpsRepoUrl(parseGithubRepoFullName(repoFullName))
    : getDefaultRepoUrl();
  const storedAttachments = await db.listTaskAttachments(taskId);
  const attachments = [];
  for (const row of storedAttachments) {
    let storageKey: string;
    try {
      storageKey = assertOwnedStorageKey(userId, row.id, row.storageKey);
    } catch {
      continue;
    }
    const bytes = await getAttachmentBytes(storageKey);
    if (!bytes) continue;
    attachments.push({ id: row.id, filename: row.filename, bytes });
  }
  const result = await runner({
    taskId,
    userId,
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    projectMemory: shared,
    repoUrl,
    repoFullName,
    timeoutMs: getSandboxTimeoutMs(),
    maxSteps: getSandboxMaxSteps(),
    sandboxFactory: options.sandboxFactory,
    generateTextFn: options.generateTextFn,
    model: options.model,
    githubToken: options.githubToken,
    fetchFn: options.fetchFn,
    attachments,
  });

  if (result.memoryNote) {
    await writeProjectFinding(db, task.projectId, result.memoryNote);
  }

  const afterSandbox = await readRunningTask(db, taskId);
  if (afterSandbox.stopped) {
    return afterSandbox.task.result ?? "";
  }

  await db.updateTask(taskId, {
    currentStep: task.steps.length,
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

  const unmet = unmetSandboxEndState({
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    changedFiles: result.changedFiles,
    prUrl: result.prUrl,
    prNote: result.prNote,
  });
  const chatResult = result.output;
  const detailResult =
    result.detail ||
    composeTaskDetailResult({
      chatResult,
      commandsRun: result.commandsRun,
      diffStat: result.diffStat,
    });

  if (unmet) {
    const chatError = [unmet, chatResult].filter(Boolean).join("\n");
    const detailError = [unmet, detailResult].filter(Boolean).join("\n\n");
    await db.updateTask(taskId, {
      status: "needs_you",
      result: detailError,
    });
    await db.insertTaskEvent({
      taskId,
      type: "incomplete",
      payload: {
        error: unmet,
        result: chatResult,
        detail: detailResult,
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
      },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: chatError,
      taskId,
      payload: {
        errorName: "UnmetEndStateError",
        end_state: task.endState,
        result: chatResult,
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
      },
    });
    return chatError;
  }

  await completeTaskAndFanOut(userId, taskId, detailResult);
  await db.insertTaskEvent({
    taskId,
    type: "completed",
    payload: {
      result: chatResult,
      detail: detailResult,
      prUrl: result.prUrl,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
    },
  });
  await db.insertMessage({
    role: "assistant",
    kind: "result",
    content: chatResult,
    taskId,
    payload: {
      end_state: task.endState,
      result: chatResult,
      prUrl: result.prUrl,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
      memoryNote: result.memoryNote,
    },
  });
  return chatResult;
}

export async function runSubAgent(
  userId: string,
  taskId: string,
  options: RunSubAgentOptions = {},
) {
  return runWithUserModels(userId, "worker", async () => {
    const db = createScopedDb(userId);
    const task = await db.getTask(taskId);
    if (!task) {
      throw new Error("Task not found");
    }
    if (task.status !== "in_progress") {
      throw new UnapprovedTaskError(taskId, task.status);
    }

    const useSandbox = Boolean(options.sandboxFactory) || isSandboxEnabled();

    try {
      if (useSandbox) {
        return await runWithUsageContext(
          { userId, taskId, role: "sandbox" },
          () => runSandboxSubAgent(userId, taskId, options),
        );
      }
      return await runWithUsageContext(
        { userId, taskId, role: "worker" },
        () => runMockSubAgent(userId, taskId),
      );
    } catch (error) {
      await markTaskFailed(userId, taskId, error);
      throw error;
    }
  });
}
