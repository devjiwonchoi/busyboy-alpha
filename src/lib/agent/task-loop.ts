import "server-only";

import { createScopedDb } from "../db/scoped";
import { isGithubMockEnabled, seedGithubMockPull } from "../github-mock";
import {
  lookupPullRequestHead,
  markPullRequestReadyForReview,
  publishSandboxChanges,
  readFailedCheckLogs,
  readRepoDefaultBranch,
} from "../github-publish";
import { readPullRequestStatus } from "../github-pr-status";
import { readGithubPullRequestReviews } from "../github-read";
import { parseExistingWorkTarget, taskRequestsPullRequest } from "../github-target";
import {
  CI_POLL_INTERVAL_MS,
  CI_POLL_TIMEOUT_MS,
  MAX_CI_FIX_ATTEMPTS,
  type LoopPhase,
} from "../loop-model";
import {
  composeChatTaskResult,
  composeTaskDetailResult,
  parseGithubPullUrl,
  type StructuredTaskResult,
} from "../task-result";
import { parseGithubRepoFullName } from "./sandbox-security";

export type LoopTask = {
  id: string;
  intention: string;
  endState: string;
  steps: string[];
  repoFullName?: string | null;
  projectId?: string | null;
  prUrl?: string | null;
  prNumber?: number | null;
  headBranch?: string | null;
};

export async function taskApprovalStillActive(
  userId: string,
  taskId: string,
): Promise<boolean> {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task || task.status !== "in_progress" || task.editRequested) {
    return false;
  }
  const { taskFieldsMatchApproval } = await import("./task-approval");
  const confirmation = await db.getLatestConfirmation(taskId);
  if (confirmation) {
    const payload = confirmation.payload as {
      decision?: string;
      intention?: string;
      end_state?: string;
      endState?: string;
    } | null;
    if (payload?.decision !== "approve") return false;
    if (task.approvedHash) return taskFieldsMatchApproval(task);
    if (payload.intention && payload.intention !== task.intention) return false;
    const approvedEndState = payload.end_state ?? payload.endState;
    if (approvedEndState && approvedEndState !== task.endState) return false;
    return true;
  }
  if (task.approvedHash) return taskFieldsMatchApproval(task);
  return true;
}

async function setLoop(
  userId: string,
  taskId: string,
  patch: {
    loopPhase?: LoopPhase;
    status?: "in_progress" | "needs_you" | "failed" | "ready_for_review";
    prUrl?: string | null;
    prNumber?: number | null;
    headBranch?: string | null;
    ciState?: string | null;
    prDraft?: boolean;
    loopAttempt?: number;
    loopError?: string | null;
    result?: string | null;
    repoFullName?: string | null;
  },
) {
  if (!(await taskApprovalStillActive(userId, taskId))) {
    return;
  }
  const db = createScopedDb(userId);
  await db.updateTask(taskId, { ...patch, lastProgressAt: new Date() });
  await db.insertTaskEvent({
    taskId,
    type: "loop",
    payload: patch,
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function resolvePublishBranch(input: {
  task: LoopTask;
  token: string | null;
  fetchFn?: typeof fetch;
  defaultBranch: string;
}): Promise<{
  branch: string;
  reuseExisting: boolean;
  prUrl: string | null;
  prNumber: number | null;
}> {
  const target = parseExistingWorkTarget(input.task);
  const repoName = input.task.repoFullName?.trim();
  if (target.prNumber && repoName && input.token) {
    const repo = parseGithubRepoFullName(repoName);
    if (isGithubMockEnabled()) {
      seedGithubMockPull({
        owner: repo.owner,
        repo: repo.repo,
        number: target.prNumber,
        branch: target.branch || `busyboy/task-existing${target.prNumber}`,
        title: `Existing PR #${target.prNumber}`,
        body: input.task.intention,
      });
    }
    const head = await lookupPullRequestHead({
      owner: repo.owner,
      repo: repo.repo,
      prNumber: target.prNumber,
      token: input.token,
      fetchFn: input.fetchFn,
    });
    if (!head) {
      throw new Error(
        `Could not read pull request #${target.prNumber} to reuse its head branch.`,
      );
    }
    const expectedRepo = `${repo.owner}/${repo.repo}`.toLowerCase();
    if (!head.headRepo.trim() || head.headRepo.trim().toLowerCase() !== expectedRepo) {
      throw new Error(
        "Fork pull requests cannot be updated because the head repository is not the task repository.",
      );
    }
    const defaultBranch = await readRepoDefaultBranch({
      fetchFn: input.fetchFn ?? fetch,
      token: input.token,
      repo,
    });
    if (head.branch === defaultBranch) {
      throw new Error(
        `Refusing to publish onto the repository default branch ${defaultBranch}.`,
      );
    }
    return {
      branch: head.branch,
      reuseExisting: true,
      prUrl: head.url,
      prNumber: target.prNumber,
    };
  }
  if (target.branch) {
    return {
      branch: target.branch,
      reuseExisting: true,
      prUrl: input.task.prUrl ?? null,
      prNumber: target.prNumber,
    };
  }
  return {
    branch: input.defaultBranch,
    reuseExisting: false,
    prUrl: null,
    prNumber: null,
  };
}

async function waitForCi(input: {
  userId: string;
  taskId: string;
  prUrl: string;
  token: string | null;
  fetchFn?: typeof fetch;
}): Promise<Awaited<ReturnType<typeof readPullRequestStatus>> | null> {
  const started = Date.now();
  const timeout = isGithubMockEnabled() || process.env.VITEST === "true"
    ? 5_000
    : CI_POLL_TIMEOUT_MS;
  const interval = isGithubMockEnabled() || process.env.VITEST === "true"
    ? 10
    : CI_POLL_INTERVAL_MS;
  if (!(await taskApprovalStillActive(input.userId, input.taskId))) {
    return null;
  }
  let latest = await readPullRequestStatus(input);
  while (latest.ciState === "pending" && Date.now() - started < timeout) {
    await sleep(interval);
    if (!(await taskApprovalStillActive(input.userId, input.taskId))) {
      return null;
    }
    latest = await readPullRequestStatus(input);
  }
  return latest;
}

export async function monitorPullRequestLoop(input: {
  userId: string;
  task: LoopTask;
  prUrl: string;
  branch: string;
  token: string | null;
  writeToken?: string | null;
  fetchFn?: typeof fetch;
  detail: string;
  selfReviewPassed: boolean;
  fixCi?: (logs: string, attempt: number) => Promise<{ published: boolean; detail: string }>;
  verifyPreview?: (input: {
    prUrl: string;
    headSha: string | null;
  }) => Promise<{ ok: boolean; note: string; detail?: string }>;
}): Promise<{
  status: "ready_for_review" | "failed" | "stopped";
  chat: string;
  detail: string;
  structured: StructuredTaskResult;
}> {
  const parsed = parseGithubPullUrl(input.prUrl);
  if (!parsed) {
    throw new Error("Published pull request URL is invalid.");
  }

  const stopped = async () => {
    const structured: StructuredTaskResult = {
      outcome: "Task approval was revoked, so CI retries stopped.",
      prUrl: input.prUrl,
      prState: "open",
      ciState: "unknown",
      next: null,
      kind: "needs_you",
    };
    return {
      status: "stopped" as const,
      chat: composeChatTaskResult(structured),
      detail: input.detail,
      structured,
    };
  };

  let detail = input.detail;
  let attempt = 0;
  if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
    return stopped();
  }
  await setLoop(input.userId, input.task.id, {
    loopPhase: "monitor",
    status: "in_progress",
    prUrl: input.prUrl,
    prNumber: parsed.number,
    headBranch: input.branch,
    prDraft: true,
    repoFullName: `${parsed.owner}/${parsed.repo}`,
  });

  while (attempt <= MAX_CI_FIX_ATTEMPTS) {
    const status = await waitForCi({
      userId: input.userId,
      taskId: input.task.id,
      prUrl: input.prUrl,
      token: input.token,
      fetchFn: input.fetchFn,
    });
    if (!status || !(await taskApprovalStillActive(input.userId, input.task.id))) {
      return stopped();
    }
    await setLoop(input.userId, input.task.id, {
      ciState: status.ciState,
      loopPhase: status.ciState === "failing" ? "fix_ci" : "monitor",
    });

    if (status.prState === "merged") {
      const structured: StructuredTaskResult = {
        outcome: "The pull request already merged.",
        prUrl: input.prUrl,
        prState: "merged",
        ciState: status.ciState,
        next: null,
        kind: "done",
      };
      return {
        status: "ready_for_review",
        chat: composeChatTaskResult(structured),
        detail,
        structured,
      };
    }

    if (status.ciState === "passing" && input.selfReviewPassed) {
      if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
        return stopped();
      }
      if (input.verifyPreview) {
        const verified = await input.verifyPreview({
          prUrl: input.prUrl,
          headSha: status.headSha,
        });
        if (!verified.ok) {
          if (attempt >= MAX_CI_FIX_ATTEMPTS || !input.fixCi) {
            const structured: StructuredTaskResult = {
              outcome: "Preview verification failed, so this is not ready for review.",
              prUrl: input.prUrl,
              prState: status.prState,
              ciState: "passing",
              next: "Retry the task or edit the end state.",
              kind: "failed",
            };
            const chat = composeChatTaskResult(structured);
            await setLoop(input.userId, input.task.id, {
              status: "failed",
              loopPhase: "monitor",
              ciState: "passing",
              loopAttempt: attempt,
              loopError: verified.note,
              result: `${verified.note}\n\n${verified.detail || detail}`,
            });
            await createScopedDb(input.userId).updateTask(input.task.id, {
              recoveryActive: false,
            });
            return {
              status: "failed",
              chat,
              detail: `${verified.note}\n\n${verified.detail || detail}`,
              structured,
            };
          }
          attempt += 1;
          await setLoop(input.userId, input.task.id, {
            loopPhase: "fix_ci",
            loopAttempt: attempt,
            loopError: verified.note,
          });
          const fixed = await input.fixCi(verified.note, attempt);
          detail = fixed.detail || verified.detail || detail;
          continue;
        }
        if (verified.detail) detail = verified.detail;
      }
      if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
        return stopped();
      }
      const writeToken = input.writeToken ?? input.token;
      if (writeToken) {
        await markPullRequestReadyForReview({
          owner: parsed.owner,
          repo: parsed.repo,
          prNumber: parsed.number,
          token: writeToken,
          fetchFn: input.fetchFn,
        });
      }
      if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
        return stopped();
      }
      const structured: StructuredTaskResult = {
        outcome: "The pull request is ready for review.",
        prUrl: input.prUrl,
        prState: "open",
        ciState: "passing",
        next: "Please review the pull request.",
        kind: "done",
      };
      const chat = composeChatTaskResult(structured);
      await setLoop(input.userId, input.task.id, {
        loopPhase: "ready_for_review",
        status: "ready_for_review",
        ciState: "passing",
        prDraft: false,
        loopError: null,
        result: detail,
      });
      return { status: "ready_for_review", chat, detail, structured };
    }

    if (status.ciState === "failing" || status.ciState === "pending" || status.ciState === "unknown") {
      const logs =
        status.headSha && input.token
          ? await readFailedCheckLogs({
              owner: parsed.owner,
              repo: parsed.repo,
              sha: status.headSha,
              token: input.token,
              fetchFn: input.fetchFn,
            })
          : `CI is ${status.ciState}.`;
      let reviewNotes = "";
      if (input.token) {
        try {
          const reviews = await readGithubPullRequestReviews({
            owner: parsed.owner,
            repo: parsed.repo,
            token: input.token,
            fetchFn: input.fetchFn,
            prNumber: parsed.number,
          });
          const unresolved = reviews.threads.filter((thread) => !thread.resolved);
          if (reviews.comments.length > 0 || unresolved.length > 0) {
            reviewNotes = [
              "Review comments:",
              ...reviews.comments.map(
                (comment) =>
                  `- ${comment.author ?? "reviewer"} on ${comment.path ?? "diff"}: ${comment.body}`,
              ),
              ...unresolved.flatMap((thread) =>
                thread.comments.map(
                  (comment) =>
                    `- unresolved ${comment.author ?? "reviewer"} on ${comment.path ?? "diff"}: ${comment.body}`,
                ),
              ),
            ].join("\n");
          }
        } catch (error) {
          reviewNotes =
            error instanceof Error
              ? `Could not read review comments: ${error.message}`
              : "Could not read review comments.";
        }
      }
      const combinedLogs = [logs, reviewNotes].filter(Boolean).join("\n\n");
      if (attempt >= MAX_CI_FIX_ATTEMPTS || !input.fixCi) {
        const reason = [
          `CI is ${status.ciState} after ${attempt} fix ${attempt === 1 ? "attempt" : "attempts"}.`,
          combinedLogs,
        ].join(" ");
        const structured: StructuredTaskResult = {
          outcome: "CI is still failing, so this is not ready for review.",
          prUrl: input.prUrl,
          prState: status.prState,
          ciState: status.ciState === "pending" ? "pending" : "failing",
          next: "Retry the task or edit the end state.",
          kind: "failed",
        };
        const chat = composeChatTaskResult(structured);
        await setLoop(input.userId, input.task.id, {
          status: "failed",
          loopPhase: "monitor",
          ciState: status.ciState,
          loopAttempt: attempt,
          loopError: reason,
          result: `${reason}\n\n${detail}`,
        });
        await createScopedDb(input.userId).updateTask(input.task.id, {
          recoveryActive: false,
        });
        return { status: "failed", chat, detail: `${reason}\n\n${detail}`, structured };
      }
      attempt += 1;
      if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
        return stopped();
      }
      await setLoop(input.userId, input.task.id, {
        loopPhase: "fix_ci",
        loopAttempt: attempt,
        loopError: combinedLogs,
      });
      const fixed = await input.fixCi(combinedLogs, attempt);
      detail = fixed.detail || detail;
      if (!fixed.published) {
        continue;
      }
    }
  }

  const structured: StructuredTaskResult = {
    outcome: "CI is still failing, so this is not ready for review.",
    prUrl: input.prUrl,
    prState: "open",
    ciState: "failing",
    next: "Retry the task or edit the end state.",
    kind: "failed",
  };
  return {
    status: "failed",
    chat: composeChatTaskResult(structured),
    detail,
    structured,
  };
}

export async function publishMockPullRequest(input: {
  userId: string;
  task: LoopTask;
  token: string;
  fetchFn?: typeof fetch;
  branch: string;
  reuseExisting: boolean;
  changedPath?: string;
}): Promise<{ prUrl: string; branch: string }> {
  if (!(await taskApprovalStillActive(input.userId, input.task.id))) {
    throw new Error("Task approval was revoked, so the pull request was not published.");
  }
  const repo = parseGithubRepoFullName(
    input.task.repoFullName?.trim() || "devjiwonchoi/busyboy-alpha",
  );
  const published = await publishSandboxChanges({
    owner: repo.owner,
    repo: repo.repo,
    branch: input.branch,
    baseBranch: "main",
    token: input.token,
    intention: input.task.intention,
    endState: input.task.endState,
    changes: [
      {
        path: input.changedPath ?? "README.md",
        action: "upsert",
        content: Buffer.from(`# busyboy-alpha\n\n${input.task.intention}\n`, "utf8"),
      },
    ],
    fetchFn: input.fetchFn,
    updateExisting: input.reuseExisting,
    reusePullRequest: input.reuseExisting,
    draft: !input.reuseExisting,
    expectedPrNumber: input.task.prNumber ?? parseGithubPullUrl(input.task.prUrl)?.number ?? null,
    userId: input.userId,
    taskId: input.task.id,
  });
  if (!published.prUrl) {
    throw new Error(published.note || "The pull request could not be opened.");
  }
  return { prUrl: published.prUrl, branch: published.branch };
}

export function taskNeedsPullRequestLoop(task: {
  intention: string;
  endState: string;
  steps: string[];
}): boolean {
  return taskRequestsPullRequest(task);
}

export function loopDetail(input: {
  chat: string;
  narrative?: string;
  changedFiles?: string[];
  commandsRun?: string[];
  diffStat?: string | null;
  phase?: string | null;
  ciState?: string | null;
  error?: string | null;
  prUrl?: string | null;
}): string {
  return composeTaskDetailResult({
    chatResult: [
      input.chat,
      input.prUrl ? `Pull request: ${input.prUrl}` : "",
      input.phase ? `Loop: ${input.phase}` : "",
      input.ciState ? `CI: ${input.ciState}` : "",
      input.error ?? "",
    ]
      .filter(Boolean)
      .join("\n"),
    narrative: input.narrative,
    changedFiles: input.changedFiles,
    commandsRun: input.commandsRun,
    diffStat: input.diffStat,
  });
}
