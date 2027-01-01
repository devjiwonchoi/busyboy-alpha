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
import { judgeTaskEndState, unmetPublishEndState } from "./task-end-state";
import { formatErrorForUser } from "../format-error";
import { syncProjectMemoryAtStepBoundary, writeProjectFinding } from "../memory";
import { completeTaskAndFanOut } from "../task-updates";
import { emitPrEvent, emitTaskFailed } from "../notifications/emit";
import { assertWithinBudget, WORKER_CAPS } from "./caps";
import { getAgentProvider } from "./get-provider";
import { runWithUserModels } from "./model-context";
import { runTaskInSandbox, type SandboxRunInput } from "./sandbox-runner";
import {
  CloudSandboxRunner,
  LocalDaemonRunner,
  runLeasedTaskStep,
  withTaskLease,
} from "../runner";
import { chooseRunner } from "../runner/route";
import { persistStepSession } from "../runner/step-session";
import { cloudRunnerId } from "../runner/types";
import { ensureCloudRunner } from "../runner/execute-step";
import { retrievePublicWeb } from "./web-tools";
import type { CreateSandboxSession } from "./sandbox";
import { runAllowedTool } from "./tools";
import { runWithUsageContext } from "../usage-context";
import { payloadHasExternalContent } from "./taint";
import {
  composeChatTaskResult,
  composeTaskDetailResult,
  defaultNextLine,
  fallbackOutcome,
  parseGithubPullUrl,
  type StructuredTaskResult,
} from "../task-result";
import { generateTaskOutcome } from "./outcome";
import {
  FORCE_PR_RESULT_INTENTION,
  FORCE_SCREENSHOT_RESULT_INTENTION,
} from "./mock-provider";
import {
  loopDetail,
  monitorPullRequestLoop,
  publishMockPullRequest,
  resolvePublishBranch,
  taskNeedsPullRequestLoop,
} from "./task-loop";
import { isGithubMockEnabled } from "../github-mock";
import {
  resolveSandboxGithubReadToken,
  resolveSandboxGithubToken,
} from "../github-app";
import { sandboxBranchName } from "./sandbox-security";
import { persistTaskScreenshots } from "../attachments/evidence";
import { collectTypedWebRequests } from "./typed-web-request";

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
  githubReadToken?: string | null;
  fetchFn?: typeof fetch;
};

function isStoppedStatus(status: string) {
  return (
    status === "done" ||
    status === "canceled" ||
    status === "todo" ||
    status === "ready_for_review" ||
    status === "failed" ||
    status === "needs_you"
  );
}

async function workerMayContinue(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
  startedAttempt?: number,
) {
  const current = await db.getTask(taskId);
  if (!current || current.status !== "in_progress" || current.editRequested) {
    return false;
  }
  if (
    startedAttempt !== undefined &&
    (current.recoveryAttempt ?? 0) !== startedAttempt
  ) {
    return false;
  }
  return true;
}

async function readRunningTask(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
  startedAttempt?: number,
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
  if (
    startedAttempt !== undefined &&
    (current.recoveryAttempt ?? 0) !== startedAttempt
  ) {
    return { stopped: true as const, task: current };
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

async function taskOutputTainted(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
  payload: Record<string, unknown> | null,
) {
  if (payloadHasExternalContent(payload)) return true;
  const files = await db.listTaskAttachments(taskId);
  return files.length > 0;
}

export async function failRunningTask(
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
  const claimed = await db.claimTaskFailure(taskId, formatted.content);
  if (!claimed) {
    return;
  }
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
      tainted: await taskOutputTainted(db, taskId, {
        errorName: formatted.errorName,
        statusCode: formatted.statusCode ?? null,
        message: formatted.message,
        structured,
      }),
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
  await db.clearTaskLease(taskId);
  const latest = await db.getTask(taskId);
  if (latest?.status === "needs_you") {
    return;
  }
  await db.updateTask(taskId, { recoveryActive: false });
  const { scheduleTaskRecovery } = await import("../task-recovery");
  scheduleTaskRecovery(userId, taskId, formatted.content);
}

async function finishMockPullRequestLoop(
  userId: string,
  task: {
    id: string;
    intention: string;
    endState: string;
    steps: string[];
    repoFullName?: string | null;
    projectId?: string | null;
    prUrl?: string | null;
    headBranch?: string | null;
    refNumber?: number | null;
  },
) {
  const db = createScopedDb(userId);
  const repoFullName = task.repoFullName?.trim() || "devjiwonchoi/busyboy-alpha";
  const repo = parseGithubRepoFullName(repoFullName);
  const token =
    (await resolveSandboxGithubToken({
      userId,
      owner: repo.owner,
      repo: repo.repo,
    })) ?? (isGithubMockEnabled() ? "ghs_mock_token" : null);
  if (!token) {
    const reason =
      "GitHub write access is missing, so the pull request loop could not start.";
    const current = await db.getTask(task.id);
    if (!current || current.status !== "in_progress") {
      return reason;
    }
    await db.clearTaskLease(task.id);
    await db.updateTask(task.id, {
      status: "failed",
      loopError: reason,
      result: reason,
      recoveryActive: false,
    });
    const { scheduleTaskRecovery } = await import("../task-recovery");
    scheduleTaskRecovery(userId, task.id, reason);
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: reason,
      taskId: task.id,
      tainted: await taskOutputTainted(db, task.id, null),
    });
    return reason;
  }

  await db.updateTask(task.id, { loopPhase: "implement", repoFullName });
  const target = await resolvePublishBranch({
    task: { ...task, repoFullName },
    token,
    defaultBranch: sandboxBranchName(task.id),
  });
  await db.updateTask(task.id, {
    loopPhase: "self_review",
    headBranch: target.branch,
  });
  const published = await publishMockPullRequest({
    userId,
    task: {
      ...task,
      repoFullName,
      prNumber: target.prNumber,
      prUrl: target.prUrl,
    },
    token,
    branch: target.branch,
    reuseExisting: target.reuseExisting,
  });
  const detail = loopDetail({
    chat: "Opened a draft pull request.",
    prUrl: published.prUrl,
    changedFiles: ["README.md"],
    commandsRun: ["write_file README.md", "pnpm test"],
    diffStat: " README.md | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)",
    phase: "publish",
  });
  await db.insertMessage({
    role: "assistant",
    kind: "result",
    content: composeChatTaskResult(
      structuredResult({
        kind: "done",
        outcome: "The pull request is open.",
        prUrl: published.prUrl,
        prState: "open",
        ciState: "pending",
      }),
    ),
    taskId: task.id,
    tainted: await taskOutputTainted(db, task.id, { prUrl: published.prUrl }),
    payload: {
      prUrl: published.prUrl,
    },
  });
  const monitored = await monitorPullRequestLoop({
    userId,
    task: { ...task, repoFullName },
    prUrl: published.prUrl,
    branch: published.branch,
    token,
    writeToken: token,
    detail,
    selfReviewPassed: true,
    fixCi: async () => {
      const { taskApprovalStillActive } = await import("./task-loop");
      if (!(await taskApprovalStillActive(userId, task.id))) {
        return { published: false, detail };
      }
      const current = await db.getTask(task.id);
      const fixed = await publishMockPullRequest({
        userId,
        task: {
          ...task,
          repoFullName,
          prUrl: published.prUrl,
          prNumber: current?.prNumber ?? parseGithubPullUrl(published.prUrl)?.number ?? null,
        },
        token,
        branch: published.branch,
        reuseExisting: true,
      });
      return {
        published: Boolean(fixed.prUrl),
        detail: loopDetail({
          chat: "Pushed a CI fix to the same branch.",
          prUrl: published.prUrl,
          changedFiles: ["README.md"],
          commandsRun: ["write_file README.md", "pnpm test"],
          phase: "fix_ci",
        }),
      };
    },
  });
  if (monitored.status === "stopped") {
    return monitored.chat;
  }
  if (monitored.status === "failed") {
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: monitored.chat,
      taskId: task.id,
      tainted: await taskOutputTainted(db, task.id, {
        prUrl: published.prUrl,
        structured: monitored.structured,
      }),
      payload: {
        errorName: "CiFailedError",
        prUrl: published.prUrl,
        structured: monitored.structured,
        loopError: monitored.detail,
      },
    });
    const { scheduleTaskRecovery } = await import("../task-recovery");
    scheduleTaskRecovery(userId, task.id, monitored.detail);
    return monitored.chat;
  }
  await db.insertTaskEvent({
    taskId: task.id,
    type: "ready_for_review",
    payload: {
      result: monitored.chat,
      prUrl: published.prUrl,
      structured: monitored.structured,
    },
  });
  await db.insertMessage({
    role: "assistant",
    kind: "result",
    content: monitored.chat,
    taskId: task.id,
    tainted: await taskOutputTainted(db, task.id, {
      prUrl: published.prUrl,
      structured: monitored.structured,
    }),
    payload: {
      result: monitored.chat,
      prUrl: published.prUrl,
      structured: monitored.structured,
    },
  });
  return monitored.chat;
}

async function runMockSubAgent(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) throw new Error("Task not found");

  const provider = getAgentProvider();
  const startedAt = Date.now();
  let tokens = task.tokensUsed;
  const steps = task.steps.slice(0, WORKER_CAPS.maxSteps);
  const startedAttempt = task.recoveryAttempt ?? 0;

  if (!(await workerMayContinue(db, taskId, startedAttempt))) {
    return task.result ?? "";
  }
  await db.insertTaskEvent({
    taskId,
    type: "started",
    payload: { steps: steps.length },
  });

  for (let index = task.currentStep; index < steps.length; index += 1) {
    const running = await readRunningTask(db, taskId, startedAttempt);
    if (running.stopped) {
      return running.task.result ?? "";
    }
    const current = running.task;

    assertWithinBudget({ steps: index + 1, tokens, startedAt });

    const shared = await syncProjectMemoryAtStepBoundary(db, taskId);
    if (!(await workerMayContinue(db, taskId, startedAttempt))) {
      return current.result ?? "";
    }
    await db.insertTaskEvent({
      taskId,
      type: "step_boundary",
      payload: { index, sharedMemories: shared },
    });

    const globalMemories = (await db.listMemories("global")).map((row) => row.content);
    const { touchRunningTask } = await import("../task-watchdog");
    await touchRunningTask(userId, taskId);
    const result = await provider.runStep({
      intention: current.intention,
      endState: current.endState,
      step: steps[index] ?? "",
      stepIndex: index,
      totalSteps: steps.length,
      memories: [...globalMemories, ...shared],
      taskId,
      userId,
    });
    const afterStep = await readRunningTask(db, taskId, startedAttempt);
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

  const finishedState = await readRunningTask(db, taskId, startedAttempt);
  if (finishedState.stopped) {
    return finishedState.task.result ?? "";
  }
  const finished = finishedState.task;
  if (finished && taskNeedsPullRequestLoop(finished)) {
    return finishMockPullRequestLoop(userId, finished);
  }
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
  const screenshotEvidence = wantsScreenshot
    ? [
        {
          filename: "screenshot-1-mobile-home.png",
          bytes: Buffer.from(
            "89504e470d0a1a0a0000000d4948445200000190000000c80802000000497720b5000002054944415478daedd4310d00000804b1778244b4e208150c244daae0864bf500bc100900c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c803b0b54bb90955ffcbe6d0000000049454e44ae426082",
            "hex",
          ),
          mediaType: "image/png",
        },
      ]
    : [];
  const screenshots = wantsScreenshot
    ? await persistTaskScreenshots({
        userId,
        taskId,
        screenshots: screenshotEvidence,
      })
    : [];
  const chatScreenshot = screenshots[0] ?? null;
  const finishedTask = await db.getTask(taskId);
  await persistStepSession({
    userId,
    taskId,
    attempt: finishedTask?.attempt ?? 0,
    runnerId: cloudRunnerId(userId),
    runnerKind: "cloud",
    cli: null,
    cliSessionId: crypto.randomUUID(),
    thread: {
      messages: [{ role: "assistant", content: summary }],
      toolCalls: [],
      commands: [],
      fileEdits: wantsPr ? [{ path: "README.md", action: "update" }] : [],
      commitSha: finishedTask?.headCommit ?? null,
    },
    commitSha: finishedTask?.headCommit ?? null,
    stepIndex: finishedTask?.currentStep ?? 0,
    stepTitle: finishedTask?.steps[finishedTask.currentStep] ?? null,
    artifacts: screenshotEvidence.map((shot, index) => ({
      name: shot.filename,
      contentType: shot.mediaType || "image/png",
      kind: "screenshot" as const,
      threadRef: { kind: "message" as const, index },
      bytes: shot.bytes,
    })),
  });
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
    tainted: await taskOutputTainted(db, taskId, {
      prUrl,
      structured,
      ...(chatScreenshot ? { attachments: [chatScreenshot] } : {}),
    }),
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

  const startedAttempt = task.recoveryAttempt ?? 0;
  if (!(await workerMayContinue(db, taskId, startedAttempt))) {
    return task.result ?? "";
  }
  await db.insertTaskEvent({
    taskId,
    type: "started",
    payload: { mode: "sandbox", steps: task.steps.length },
  });

  const eventsForRetrieval = await db.listTaskEvents(taskId);
  const projectForRetrieval = task.projectId ? await db.getProject(task.projectId) : null;
  const typedRequestForRetrieval = [
    task.typedRequest ?? "",
    collectTypedWebRequests(
      eventsForRetrieval,
      projectForRetrieval?.typedRequest ?? "",
    ),
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part, index, all) => all.indexOf(part) === index)
    .join("\n");
  const retrieval = await retrievePublicWeb(typedRequestForRetrieval);

  const shared = await syncProjectMemoryAtStepBoundary(db, taskId);
  if (!(await workerMayContinue(db, taskId, startedAttempt))) {
    return task.result ?? "";
  }
  await db.insertTaskEvent({
    taskId,
    type: "step_boundary",
    payload: { index: 0, sharedMemories: shared, mode: "sandbox" },
  });

  const repoFullName =
    task.repoFullName?.trim() ||
    extractGithubRepoFullName(
      [task.intention, task.endState, ...task.steps].join("\n"),
    ) ||
    (isGithubMockEnabled() ? "devjiwonchoi/busyboy-alpha" : null);
  const repoUrl = repoFullName
    ? githubHttpsRepoUrl(parseGithubRepoFullName(repoFullName))
    : getDefaultRepoUrl();
  const events = await db.listTaskEvents(taskId);
  const project = task.projectId ? await db.getProject(task.projectId) : null;
  const typedRequest = [
    task.typedRequest ?? "",
    collectTypedWebRequests(events, project?.typedRequest ?? ""),
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part, index, all) => all.indexOf(part) === index)
    .join("\n");
  const storedAttachments = await db.listTaskAttachments(taskId, "upload");
  const attachments: Array<{
    id: string;
    filename: string;
    bytes: Buffer;
    contentType?: string;
  }> = [];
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
  const githubToken =
    options.githubToken === undefined
      ? await resolveSandboxGithubToken({
          userId,
          owner: parseGithubRepoFullName(
            repoFullName || "devjiwonchoi/busyboy-alpha",
          ).owner,
          repo: parseGithubRepoFullName(
            repoFullName || "devjiwonchoi/busyboy-alpha",
          ).repo,
          fetchFn: options.fetchFn,
        })
      : options.githubToken;
  const githubReadToken =
    options.githubReadToken !== undefined
      ? options.githubReadToken
      : options.githubToken !== undefined
        ? options.githubToken
        : await resolveSandboxGithubReadToken({
            userId,
            owner: parseGithubRepoFullName(
              repoFullName || "devjiwonchoi/busyboy-alpha",
            ).owner,
            repo: parseGithubRepoFullName(
              repoFullName || "devjiwonchoi/busyboy-alpha",
            ).repo,
            fetchFn: options.fetchFn,
          }).catch(() => null);
  const publishTarget = await resolvePublishBranch({
    task: { ...task, repoFullName },
    token: githubReadToken ?? githubToken,
    fetchFn: options.fetchFn,
    defaultBranch: sandboxBranchName(taskId),
  });
  await db.updateTask(taskId, {
    loopPhase: "implement",
    headBranch: publishTarget.branch,
    repoFullName,
  });
  const cloudRunnerOptions = {
    timeoutMs: getSandboxTimeoutMs(),
    maxSteps: getSandboxMaxSteps(),
    sandboxFactory: options.sandboxFactory,
    generateTextFn: options.generateTextFn,
    generateOutcomeFn: options.generateOutcomeFn,
    model: options.model,
    githubToken,
    githubReadToken,
    fetchFn: options.fetchFn,
    runTaskInSandbox: options.runTaskInSandbox,
  };
  const { withTaskHeartbeat } = await import("../task-watchdog");
  const result = await withTaskHeartbeat(userId, taskId, () =>
    runLeasedTaskStep({
      userId,
      taskId,
      createRunner: (record) =>
        record.kind === "local"
          ? new LocalDaemonRunner(record.id, userId)
          : new CloudSandboxRunner(record.id, cloudRunnerOptions),
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: {
          typedRequest,
          retrieval,
          projectMemory: shared,
          repoUrl,
          repoFullName,
          attachments,
          reuseExisting:
            !task.recoveryFreshSandbox &&
            (publishTarget.reuseExisting || Boolean(task.headCommit)),
          prNumber: publishTarget.prNumber,
        },
        checkpoint: {
          branch: publishTarget.branch,
          commit: task.headCommit ?? null,
        },
      },
    }),
  );

  if (result.memoryNote) {
    await writeProjectFinding(db, task.projectId, result.memoryNote, taskId);
  }

  const afterSandbox = await readRunningTask(db, taskId, startedAttempt);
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

  const publishUnmet = unmetPublishEndState({
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    changedFiles: result.changedFiles,
    prUrl: result.prUrl,
    prNote: result.prNote,
  });
  const judgment = await judgeTaskEndState({
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    changedFiles: result.changedFiles,
    prUrl: result.prUrl,
    prNote: result.prNote,
    commandsRun: result.commandsRun,
    diffStat: result.diffStat,
    workerSummary: result.detail || result.output,
    ciState: result.structured?.ciState,
    allowModel: !options.generateTextFn && process.env.VITEST !== "true",
    model: options.model,
    taskId,
  });
  const unmet = publishUnmet || (judgment.met ? null : judgment.evidence);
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
      kind: "failed",
      prUrl: result.prUrl,
      prState: result.structured?.prState,
      ciState: result.structured?.ciState,
    });
    const chatError = composeChatTaskResult(structured);
    const detailError = [unmet, detailResult].filter(Boolean).join("\n\n");
    await db.clearTaskLease(taskId);
    const afterUnmet = await db.getTask(taskId);
    if (!afterUnmet || afterUnmet.status !== "in_progress") {
      return chatError;
    }
    await db.updateTask(taskId, {
      status: "failed",
      result: detailError,
      loopError: unmet,
      recoveryActive: false,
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
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: chatError,
      taskId,
      tainted: await taskOutputTainted(db, taskId, {
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
        structured,
      }),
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
    await emitTaskFailed({
      userId,
      taskId,
      refNumber: task.refNumber,
      detail: unmet,
    });
    const { scheduleTaskRecovery } = await import("../task-recovery");
    scheduleTaskRecovery(userId, taskId, unmet);
    return chatError;
  }

  if (result.prUrl) {
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: composeChatTaskResult(
        structuredResult({
          kind: "done",
          outcome: "The pull request is open.",
          prUrl: result.prUrl,
          prState: result.structured?.prState ?? "open",
          ciState: result.structured?.ciState ?? "pending",
        }),
      ),
      taskId,
      tainted: await taskOutputTainted(db, taskId, {
        prUrl: result.prUrl,
        structured: result.structured,
      }),
      payload: {
        end_state: task.endState,
        prUrl: result.prUrl,
        structured: result.structured,
      },
    });
    const monitored = await monitorPullRequestLoop({
      userId,
      task: { ...task, repoFullName },
      prUrl: result.prUrl,
      branch: result.branch || publishTarget.branch,
      token: githubReadToken,
      writeToken: githubToken,
      fetchFn: options.fetchFn,
      detail: detailResult,
      selfReviewPassed: true,
      verifyPreview: async ({ headSha }) => {
        const { verifyPullRequestPreview } = await import("./verify-preview");
        const verified = await verifyPullRequestPreview({
          userId,
          taskId,
          intention: task.intention,
          endState: task.endState,
          prUrl: result.prUrl!,
          headSha,
          repoUrl,
          githubToken,
          githubReadToken,
          fetchFn: options.fetchFn,
          sandboxFactory: options.sandboxFactory,
          generateTextFn: options.generateTextFn,
          model: options.model,
        });
        return {
          ok: verified.ok,
          note: verified.note,
          detail: [detailResult, verified.note].filter(Boolean).join("\n\n"),
        };
      },
      fixCi: async (logs) => {
        const { taskApprovalStillActive } = await import("./task-loop");
        if (!(await taskApprovalStillActive(userId, taskId))) {
          return { published: false, detail: detailResult };
        }
        const latest = await db.getTask(taskId);
        const { withTaskHeartbeat } = await import("../task-watchdog");
        const retried = await withTaskHeartbeat(userId, taskId, () =>
          runLeasedTaskStep({
            userId,
            taskId,
            createRunner: (record) =>
              record.kind === "local"
                ? new LocalDaemonRunner(record.id, userId)
                : new CloudSandboxRunner(record.id, cloudRunnerOptions),
            step: {
              intention: task.intention,
              endState: task.endState,
              steps: task.steps,
              context: {
                projectMemory: shared,
                repoUrl,
                repoFullName,
                attachments,
                reuseExisting: true,
                prNumber:
                  publishTarget.prNumber ?? parseGithubPullUrl(result.prUrl)?.number ?? null,
                ciLogs: logs,
              },
              checkpoint: {
                branch: result.branch || publishTarget.branch,
                commit: latest?.headCommit ?? result.commit ?? null,
              },
            },
          }),
        );
        return {
          published: Boolean(retried.prUrl),
          detail: retried.detail || detailResult,
        };
      },
    });
    if (monitored.status === "stopped") {
      return monitored.chat;
    }
    if (monitored.status === "failed") {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: monitored.chat,
        taskId,
        tainted: await taskOutputTainted(db, taskId, {
          prUrl: result.prUrl,
          structured: monitored.structured,
        }),
        payload: {
          errorName: "CiFailedError",
          result: monitored.chat,
          prUrl: result.prUrl,
          structured: monitored.structured,
          loopError: monitored.detail,
        },
      });
      const { scheduleTaskRecovery } = await import("../task-recovery");
      scheduleTaskRecovery(userId, taskId, monitored.detail);
      return monitored.chat;
    }
    await db.insertTaskEvent({
      taskId,
      type: "ready_for_review",
      payload: {
        result: monitored.chat,
        detail: monitored.detail,
        prUrl: result.prUrl,
        structured: monitored.structured,
      },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: monitored.chat,
      taskId,
      tainted: await taskOutputTainted(db, taskId, {
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
        structured: monitored.structured,
      }),
      payload: {
        end_state: task.endState,
        result: monitored.chat,
        prUrl: result.prUrl,
        changedFiles: result.changedFiles,
        commandsRun: result.commandsRun,
        structured: monitored.structured,
      },
    });
    return monitored.chat;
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
    tainted: await taskOutputTainted(db, taskId, {
      prUrl: result.prUrl,
      changedFiles: result.changedFiles,
      commandsRun: result.commandsRun,
      structured,
      ...(chatScreenshot ? { attachments: [chatScreenshot] } : {}),
    }),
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

async function localRunnerPreferred(
  userId: string,
  preferredRunner?: string | null,
) {
  await ensureCloudRunner(userId);
  const runners = (await createScopedDb(userId).listRunners()).map((row) => ({
    id: row.id,
    userId: row.userId,
    kind: row.kind === "local" ? ("local" as const) : ("cloud" as const),
    name: row.name,
    lastHeartbeatAt: row.lastHeartbeatAt,
    capabilities: row.capabilities ?? {},
  }));
  const decision = chooseRunner(runners, new Date(), preferredRunner);
  return decision.action === "wait" || decision.runner.kind === "local";
}

class CloudFallbackError extends Error {
  constructor() {
    super("cloud-fallback");
    this.name = "CloudFallbackError";
  }
}

async function runLocalMockSubAgent(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) throw new Error("Task not found");
  try {
    const repoFullName =
      task.repoFullName?.trim() ||
      extractGithubRepoFullName(
        [task.intention, task.endState, ...task.steps].join("\n"),
      ) ||
      (isGithubMockEnabled() ? "devjiwonchoi/busyboy-alpha" : null);
    const repoUrl = repoFullName
      ? githubHttpsRepoUrl(parseGithubRepoFullName(repoFullName))
      : getDefaultRepoUrl();
    const result = await runLeasedTaskStep({
      userId,
      taskId,
      createRunner: (record) => {
        if (record.kind !== "local") throw new CloudFallbackError();
        return new LocalDaemonRunner(record.id, userId);
      },
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: {
          projectMemory: [],
          typedRequest: task.typedRequest ?? undefined,
          repoUrl,
          repoFullName,
          reuseExisting: !task.recoveryFreshSandbox,
        },
        checkpoint: {
          branch: task.headBranch,
          commit: task.headCommit ?? null,
        },
      },
    });
    const detail = result.detail || result.output;
    await completeTaskAndFanOut(userId, taskId, detail);
    await db.insertTaskEvent({
      taskId,
      type: "completed",
      payload: {
        result: result.output,
        detail,
        prUrl: result.prUrl,
        structured: result.structured,
        mode: "local",
      },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: result.structured.outcome || result.output,
      taskId,
    });
    return detail;
  } catch (error) {
    if (error instanceof CloudFallbackError) {
      return withTaskLease({
        userId,
        taskId,
        run: () => runMockSubAgent(userId, taskId),
      });
    }
    throw error;
  }
}

export async function runSubAgent(
  userId: string,
  taskId: string,
  options: RunSubAgentOptions = {},
) {
  const dbForModel = createScopedDb(userId);
  const taskForModel = await dbForModel.getTask(taskId);
  const run = async () => {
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
      const { assertApprovedTaskScope } = await import("./approved-task-scope");
      await assertApprovedTaskScope(userId, taskId);
      const startedAttempt = task.recoveryAttempt ?? 0;
      if (useSandbox) {
        const sandboxResult = await runWithUsageContext(
          { userId, taskId, role: "sandbox" },
          () => runSandboxSubAgent(userId, taskId, options),
        );
        const latest = await db.getTask(taskId);
        if (latest && latest.recoveryAttempt === startedAttempt) {
          await db.updateTask(taskId, { recoveryActive: false, recoveryFreshSandbox: false });
        }
        return sandboxResult;
      }
      if (await localRunnerPreferred(userId, task.preferredRunner)) {
        const { withTaskHeartbeat } = await import("../task-watchdog");
        const localResult = await runWithUsageContext(
          { userId, taskId, role: "worker" },
          () => withTaskHeartbeat(userId, taskId, () => runLocalMockSubAgent(userId, taskId)),
        );
        await db.updateTask(taskId, { recoveryActive: false, recoveryFreshSandbox: false });
        return localResult;
      }
      const result = await runWithUsageContext(
        { userId, taskId, role: "worker" },
        () =>
          withTaskLease({
            userId,
            taskId,
            run: () => runMockSubAgent(userId, taskId),
          }),
      );
      const latest = await db.getTask(taskId);
      if (latest && latest.recoveryAttempt === startedAttempt) {
        await db.updateTask(taskId, { recoveryActive: false, recoveryFreshSandbox: false });
      }
      return result;
    } catch (error) {
      await failRunningTask(userId, taskId, error);
      throw error;
    }
  };
  if (taskForModel?.recoveryWorkerModel) {
    const { runWithWorkerModel } = await import("./model-context");
    return runWithWorkerModel(userId, taskForModel.recoveryWorkerModel, run);
  }
  return runWithUserModels(userId, "worker", run);
}
