import "server-only";

import { extractGithubRepoFullName, parseGithubRepoFullName } from "./agent/sandbox-security";
import { taskRequestsPullRequest } from "./github-target";
import { createScopedDb } from "./db/scoped";
import { getDb } from "./db/client";
import { user } from "./db/schema";
import { eq } from "drizzle-orm";
import { getDefaultRepoUrl, getGithubToken, isTestAuthEnabled } from "./env";
import { githubRepoFullName, parseGithubHttpsRepo } from "./agent/sandbox-security";
import { isOwnerEmail } from "./shared-credit";
import type { NeedsYouAction } from "./db/schema";
import { emitTaskNeedsYou } from "./notifications/emit";

export class GithubConnectRequiredError extends Error {
  constructor(message = "Connect GitHub to run this repository task.") {
    super(message);
    this.name = "GithubConnectRequiredError";
  }
}

export const CONNECT_GITHUB_ACTION: NeedsYouAction = {
  label: "Connect GitHub",
  kind: "reconnect_github",
  payload: { href: "/settings" },
  reason: "Connect GitHub to run this repository task.",
  attempts: [],
};

const CODE_CHANGE_PATTERN =
  /\b(readme(?:\.md)?|commit(?:s|ted|ting)?|git push|clone(?:d|s)?|code change|edit (?:the )?(?:file|code|readme)|repository|\brepo\b|homepage|pull request|\bPRs?\b)\b/i;

type TaskRepoInput = {
  repoFullName?: string | null;
  intention: string;
  endState: string;
  steps?: string[];
  typedRequest?: string | null;
};

const githubCallsByUser = new Map<string, number>();
const disconnectedTestUsers = new Set<string>();

function taskText(task: TaskRepoInput): string {
  return [task.typedRequest ?? "", task.intention, task.endState, ...(task.steps ?? [])]
    .filter(Boolean)
    .join("\n");
}

export function explicitTaskRepoFullName(task: TaskRepoInput): string | null {
  const stored = task.repoFullName?.trim();
  if (stored) {
    try {
      const parsed = parseGithubRepoFullName(stored);
      return `${parsed.owner}/${parsed.repo}`;
    } catch {
      // Fall through to text extraction.
    }
  }
  return extractGithubRepoFullName(taskText(task));
}

export function taskTargetsRepository(task: TaskRepoInput): boolean {
  if (explicitTaskRepoFullName(task)) return true;
  if (taskRequestsPullRequest(task)) return true;
  return CODE_CHANGE_PATTERN.test(taskText(task));
}

export function noteGithubCall(userId?: string | null) {
  const id = userId?.trim();
  if (!id) return;
  if (!isTestAuthEnabled() && process.env.VITEST !== "true") return;
  githubCallsByUser.set(id, (githubCallsByUser.get(id) ?? 0) + 1);
}

export function githubCallCount(userId: string): number {
  return githubCallsByUser.get(userId) ?? 0;
}

export function resetGithubCallCountsForTests() {
  githubCallsByUser.clear();
}

export function markTestGithubDisconnected(userId: string) {
  if (!isTestAuthEnabled() && process.env.VITEST !== "true") return;
  disconnectedTestUsers.add(userId);
}

export function isTestGithubDisconnected(userId?: string | null): boolean {
  const id = userId?.trim();
  if (!id) return false;
  if (!isTestAuthEnabled() && process.env.VITEST !== "true") return false;
  return disconnectedTestUsers.has(id);
}

async function loadUserEmail(userId: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return rows[0]?.email?.trim() || null;
}

export async function userMayUseOwnerDefaultRepo(userId: string): Promise<boolean> {
  const email = await loadUserEmail(userId);
  if (isOwnerEmail(email)) return true;
  if (isTestAuthEnabled() || process.env.VITEST === "true") {
    return isOwnerEmail(`${userId.trim().toLowerCase()}@example.com`);
  }
  return false;
}

export async function userHasGithubConnection(userId: string): Promise<boolean> {
  if (isTestGithubDisconnected(userId)) return false;
  const { isGithubMockEnabled } = await import("./github-mock");
  if (isGithubMockEnabled()) return true;
  if (process.env.VITEST === "true") return true;
  const installations = await createScopedDb(userId).listGithubInstallations();
  if (installations.length > 0) return true;
  if (!getGithubToken()) return false;
  return userMayUseOwnerDefaultRepo(userId);
}

export async function resolveTaskRepoFullName(
  userId: string,
  task: TaskRepoInput,
): Promise<string | null> {
  const explicit = explicitTaskRepoFullName(task);
  if (explicit) return explicit;
  if (!taskTargetsRepository(task)) return null;

  const { listAccessibleGithubRepos } = await import("./github-app");
  const repos = await listAccessibleGithubRepos(userId);
  if (repos[0]?.fullName) return repos[0].fullName;

  if ((await userMayUseOwnerDefaultRepo(userId)) || process.env.VITEST === "true") {
    return githubRepoFullName(parseGithubHttpsRepo(getDefaultRepoUrl()));
  }
  const { isGithubMockEnabled } = await import("./github-mock");
  if (isGithubMockEnabled() && !isTestGithubDisconnected(userId)) {
    return githubRepoFullName(parseGithubHttpsRepo(getDefaultRepoUrl()));
  }
  return null;
}

export function isGithubConnectRequiredError(error: unknown): boolean {
  if (error instanceof GithubConnectRequiredError) return true;
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /connect github to run this repository task/i.test(message);
}

export function isNonRetryableGithubConnectFailure(reason: string): boolean {
  return (
    /connect github to run this repository task/i.test(reason) ||
    (/github/i.test(reason) &&
      /(not authorized|write access|read access|connect github)/i.test(reason) &&
      /(not available|not authorized|connect github)/i.test(reason))
  );
}

export async function parkTaskForGithubConnect(input: {
  userId: string;
  taskId: string;
}): Promise<void> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) return;
  if (task.status === "needs_you" && task.needsYouAction?.kind === "reconnect_github") {
    return;
  }
  const action = CONNECT_GITHUB_ACTION;
  await db.updateTask(task.id, {
    status: "needs_you",
    recoveryActive: false,
    needsYouAction: action,
    loopError: action.reason,
    result: action.reason,
    workflowRunId: null,
  });
  await db.insertTaskEvent({
    taskId: task.id,
    type: "needs_you",
    payload: { reason: action.reason, action },
  });
  const message = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: `${action.reason} ${action.label}`,
    taskId: task.id,
    payload: {
      taskId: task.id,
      intention: task.intention,
      end_state: task.endState,
      originalEndState: task.endState,
      steps: task.steps,
      priority: task.priority,
      refNumber: task.refNumber ?? null,
      status: "needs_you",
      recoveryExhausted: false,
      needsYouAction: action,
      error: action.reason,
    },
  });
  await emitTaskNeedsYou({
    userId: input.userId,
    taskId: task.id,
    refNumber: task.refNumber,
    messageId: message.id,
    title: action.label,
    detail: action.reason,
  });
}

export async function ensureTaskGithubAccess(
  userId: string,
  task: TaskRepoInput & { id: string },
): Promise<{ blocked: boolean; repoFullName: string | null }> {
  if (!taskTargetsRepository(task)) {
    return { blocked: false, repoFullName: null };
  }
  const connected = await userHasGithubConnection(userId);
  const repoFullName = await resolveTaskRepoFullName(userId, task);
  if (!connected || !repoFullName) {
    await parkTaskForGithubConnect({ userId, taskId: task.id });
    return { blocked: true, repoFullName: null };
  }
  return { blocked: false, repoFullName };
}
