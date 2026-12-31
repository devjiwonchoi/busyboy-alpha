import "server-only";

import { createScopedDb } from "../db/scoped";
import { isGithubMockEnabled, seedGithubMockPull } from "../github-mock";
import {
  lookupPullRequestHead,
  markPullRequestReadyForReview,
  publishSandboxChanges,
  readFailedCheckLogs,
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
import { sandboxTaskRequirements } from "./task-end-state";

export type LoopTask = {
  id: string;
  intention: string;
  endState: string;
  steps: string[];
  repoFullName?: string | null;
  projectId?: string | null;
  prUrl?: string | null;
  headBranch?: string | null;
};

async function setLoop(
  userId: string,
  taskId: string,
  patch: {
    loopPhase?: LoopPhase;
    status?: "in_progress" | "needs_you" | "ready_for_review";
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
  const db = createScopedDb(userId);
  await db.updateTask(taskId, patch);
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
  prUrl: string;
  token: string | null;
  fetchFn?: typeof fetch;
}): Promise<Awaited<ReturnType<typeof readPullRequestStatus>>> {
  const started = Date.now();
  const timeout = isGithubMockEnabled() || process.env.VITEST === "true"
    ? 5_000
    : CI_POLL_TIMEOUT_MS;
  const interval = isGithubMockEnabled() || process.env.VITEST === "true"
    ? 10
    : CI_POLL_INTERVAL_MS;
  let latest = await readPullRequestStatus(input);
  while (latest.ciState === "pending" && Date.now() - started < timeout) {
    await sleep(interval);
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
}): Promise<{
  status: "ready_for_review" | "needs_you";
  chat: string;
  detail: string;
  structured: StructuredTaskResult;
}> {
  const parsed = parseGithubPullUrl(input.prUrl);
  if (!parsed) {
    throw new Error("Published pull request URL is invalid.");
  }

  let detail = input.detail;
  let attempt = 0;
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
      prUrl: input.prUrl,
      token: input.token,
      fetchFn: input.fetchFn,
    });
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
        korean: false,
      };
      return {
        status: "ready_for_review",
        chat: composeChatTaskResult(structured),
        detail,
        structured,
      };
    }

    if (status.ciState === "passing" && input.selfReviewPassed) {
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
      const structured: StructuredTaskResult = {
        outcome: "The pull request is ready for review.",
        prUrl: input.prUrl,
        prState: "open",
        ciState: "passing",
        next: "Please review the pull request.",
        kind: "done",
        korean: false,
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
          kind: "needs_you",
          korean: false,
        };
        const chat = composeChatTaskResult(structured);
        await setLoop(input.userId, input.task.id, {
          status: "needs_you",
          loopPhase: "monitor",
          ciState: status.ciState,
          loopAttempt: attempt,
          loopError: reason,
          result: `${reason}\n\n${detail}`,
        });
        return { status: "needs_you", chat, detail: `${reason}\n\n${detail}`, structured };
      }
      attempt += 1;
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
    kind: "needs_you",
    korean: false,
  };
  return {
    status: "needs_you",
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
  return (
    sandboxTaskRequirements(task).requiresPullRequest ||
    taskRequestsPullRequest(task)
  );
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
