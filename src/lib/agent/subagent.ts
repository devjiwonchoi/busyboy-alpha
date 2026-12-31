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
import {
  emitPrEvent,
  emitTaskFailed,
  emitTaskNeedsYou,
} from "../notifications/emit";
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
  defaultNextLine,
  fallbackOutcome,
  type StructuredTaskResult,
} from "../task-result";
import { generateTaskOutcome } from "./outcome";
import {
  FORCE_PR_RESULT_INTENTION,
  FORCE_SCREENSHOT_RESULT_INTENTION,
} from "./mock-provider";
import { persistTaskScreenshots } from "../attachments/evidence";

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
  generateOutcomeFn?: SandboxRunInput["generateOutcomeFn"];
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

function structuredResult(input: {
  kind: StructuredTaskResult["kind"];
  outcome?: string;
  prUrl?: string | null;
  prState?: StructuredTaskResult["prState"];
  ciState?: StructuredTaskResult["ciState"];
  next?: string | null;
}): StructuredTaskResult {
  return {
    outcome:
      input.outcome ??
      fallbackOutcome({
        kind: input.kind,
        prUrl: input.prUrl,
        ciState: input.ciState,
      }),
    prUrl: input.prUrl ?? null,
    prState: input.prState ?? (input.prUrl ? "unknown" : "none"),
    ciState: input.ciState ?? (input.prUrl ? "unknown" : "none"),
    next:
      input.next === undefined
        ? defaultNextLine({
            kind: input.kind,
            prUrl: input.prUrl,
            prState: input.prState ?? (input.prUrl ? "unknown" : "none"),
            ciState: input.ciState ?? (input.prUrl ? "unknown" : "none"),
          })
        : input.next,
    kind: input.kind,
  };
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
  const structured = structuredResult({
    kind: "failed",
  });
  const chat = composeChatTaskResult(structured);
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
      content: chat,
      taskId,
      payload: {
        errorName: formatted.errorName,
        statusCode: formatted.statusCode ?? null,
        message: formatted.message,
        structured,
      },
    });
  } catch (insertError) {
    console.error("[busyboy] Failed to write worker error reply", insertError);
  }
  await emitTaskFailed({
    userId,
    taskId,
    refNumber: current.refNumber,
    detail: current.intention,
  });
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
      if (current.projectId) {
        await db.insertMemory({
          scope: "temp",
          projectId: current.projectId,
          taskId,
          kind: "finding",
          writer: "worker",
          content: result.finding,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      }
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
  const wantsPr = Boolean(finished?.intention.includes(FORCE_PR_RESULT_INTENTION));
  const wantsScreenshot = Boolean(
    finished?.intention.includes(FORCE_SCREENSHOT_RESULT_INTENTION),
  );
  const prUrl = wantsPr
    ? "https://github.com/devjiwonchoi/busyboy-alpha/pull/22"
    : null;
  const outcome = await generateTaskOutcome({
    intention: finished?.intention ?? "",
    endState: finished?.endState ?? "",
    kind: "done",
    prUrl,
    prState: prUrl ? "open" : "none",
    ciState: prUrl ? "pending" : "none",
    diffSummary: wantsPr ? "1 path updated" : "no file changes",
    allowModel: false,
  });
  const structured = structuredResult({
    kind: "done",
    outcome,
    prUrl,
    prState: prUrl ? "open" : "none",
    ciState: prUrl ? "pending" : "none",
  });
  const summary = composeChatTaskResult(structured);
  const detail = wantsPr
    ? composeTaskDetailResult({
        chatResult: summary,
        narrative: finished?.endState ?? "",
        changedFiles: ["README.md"],
        diffStat: " README.md | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)",
        commandsRun: ["write_file README.md", "pnpm test"],
      })
    : summary;
  const screenshots = wantsScreenshot
    ? await persistTaskScreenshots({
        userId,
        taskId,
        screenshots: [
          {
            filename: "screenshot-1-mobile-home.png",
            bytes: Buffer.from(
              "89504e470d0a1a0a0000000d4948445200000190000000c80802000000497720b5000002054944415478daedd4310d00000804b1778244b4e208150c244daae0864bf500bc100900c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c803b0b54bb90955ffcbe6d0000000049454e44ae426082",
              "hex",
            ),
            mediaType: "image/png",
          },
        ],
      })
    : [];
  const chatScreenshot = screenshots[0] ?? null;
  await completeTaskAndFanOut(userId, taskId, detail);
  await db.insertTaskEvent({
    taskId,
    type: "completed",
    payload: { result: summary, detail, prUrl, structured, screenshots },
  });
  const resultMessage = await db.insertMessage({
    role: "assistant",
    kind: "result",
    content: summary,
    taskId,
    payload: {
      end_state: finished?.endState,
      result: summary,
      prUrl,
      structured,
      ...(chatScreenshot ? { attachments: [chatScreenshot] } : {}),
    },
  });
  if (chatScreenshot) {
    await db.bindAttachmentsToMessage([chatScreenshot.id], resultMessage.id);
  }
  if (prUrl) {
    await emitPrEvent({
      userId,
      type: "pr_ready",
      taskId,
      refNumber: finished?.refNumber,
      detail: finished?.intention,
      skipChatCard: true,
    });
  }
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
  const storedAttachments = await db.listTaskAttachments(taskId, "upload");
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
    attachments.push({
      id: row.id,
      filename: row.filename,
      bytes,
      contentType: row.contentType,
    });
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
    generateOutcomeFn: options.generateOutcomeFn,
    model: options.model,
    githubToken: options.githubToken,
    fetchFn: options.fetchFn,
    attachments,
  });

  if (result.memoryNote) {
    await writeProjectFinding(db, task.projectId, result.memoryNote, taskId);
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
  const detailResult =
    result.detail ||
    composeTaskDetailResult({
      chatResult: result.output,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
      diffStat: result.diffStat,
    });

  if (unmet) {
    const structured = structuredResult({
      kind: "needs_you",
      prUrl: result.prUrl,
      prState: result.structured?.prState,
      ciState: result.structured?.ciState,
    });
    const chatError = composeChatTaskResult(structured);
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
        result: chatError,
        detail: detailResult,
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
        structured,
      },
    });
    const errorMessage = await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: chatError,
      taskId,
      payload: {
        errorName: "UnmetEndStateError",
        end_state: task.endState,
        result: chatError,
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
        structured,
      },
    });
    await emitTaskNeedsYou({
      userId,
      taskId,
      refNumber: task.refNumber,
      messageId: errorMessage.id,
      detail: task.intention,
    });
    return chatError;
  }

  const structured = result.structured;
  const chatResult = composeChatTaskResult(structured);
  const chatScreenshot = result.screenshotAttachments?.[0] ?? null;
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
      structured,
      screenshots: result.screenshotAttachments ?? [],
    },
  });
  const resultMessage = await db.insertMessage({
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
      structured,
      ...(chatScreenshot ? { attachments: [chatScreenshot] } : {}),
    },
  });
  if (chatScreenshot) {
    await db.bindAttachmentsToMessage([chatScreenshot.id], resultMessage.id);
  }
  if (result.prUrl) {
    const prState = result.structured?.prState;
    await emitPrEvent({
      userId,
      type:
        prState === "merged"
          ? "pr_merged"
          : prState === "closed"
            ? "pr_closed"
            : "pr_ready",
      taskId,
      refNumber: task.refNumber,
      detail: task.intention,
      skipChatCard: prState !== "merged" && prState !== "closed",
    });
  }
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
