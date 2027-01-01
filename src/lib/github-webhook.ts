import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { isAllowedGithubPullUrl, parseGithubRepoFullName } from "./agent/sandbox-security";
import { findTasksByPullRequest } from "./db/lookup";
import { createScopedDb } from "./db/scoped";
import { draftRetroCopy, recordTaskRetro } from "./retros";
import { composeChatTaskResult, parseGithubPullUrl } from "./task-result";
import { payloadHasExternalContent } from "./agent/taint";
import { completeTaskAndFanOut } from "./task-updates";

export function githubWebhookSecret(): string {
  return process.env.GITHUB_APP_WEBHOOK_SECRET?.trim() ?? "";
}

export function verifyGithubWebhookSignature(input: {
  rawBody: string;
  signatureHeader: string | null;
  secret: string;
}): boolean {
  const secret = input.secret.trim();
  const header = input.signatureHeader?.trim() ?? "";
  if (!secret || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(input.rawBody).digest("hex");
  const actual = header.slice("sha256=".length);
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(actual, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function signGithubWebhookBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

type PullRequestEvent = {
  action?: string;
  pull_request?: {
    html_url?: string;
    number?: number;
    merged?: boolean;
    state?: string;
    title?: string;
    body?: string;
    head?: { ref?: string };
    base?: { repo?: { full_name?: string } };
  };
  repository?: { full_name?: string };
  installation?: { id?: number | string };
};

export async function handleGithubWebhookEvent(input: {
  event: string;
  payload: PullRequestEvent;
}): Promise<{ handled: boolean; taskIds: string[] }> {
  if (input.event !== "pull_request") {
    return { handled: false, taskIds: [] };
  }
  const action = input.payload.action ?? "";
  if (action !== "closed") {
    return { handled: false, taskIds: [] };
  }
  const pull = input.payload.pull_request;
  const parsedUrl = parseGithubPullUrl(pull?.html_url);
  const repoFullName =
    input.payload.repository?.full_name?.trim() ||
    pull?.base?.repo?.full_name?.trim() ||
    (parsedUrl ? `${parsedUrl.owner}/${parsedUrl.repo}` : "");
  let repo;
  try {
    repo = parseGithubRepoFullName(repoFullName);
  } catch {
    return { handled: false, taskIds: [] };
  }
  const prNumber = pull?.number ?? parsedUrl?.number ?? null;
  const sameRepo =
    parsedUrl &&
    parsedUrl.owner.toLowerCase() === repo.owner.toLowerCase() &&
    parsedUrl.repo.toLowerCase() === repo.repo.toLowerCase();
  const prUrl =
    parsedUrl &&
    sameRepo &&
    isAllowedGithubPullUrl(parsedUrl.url, {
      owner: parsedUrl.owner,
      repo: parsedUrl.repo,
    })
      ? parsedUrl.url
      : "";
  if (!prUrl || !prNumber) {
    return { handled: false, taskIds: [] };
  }

  const matches = await findTasksByPullRequest({
    prUrl: prUrl || null,
    prNumber,
    repoFullName: `${repo.owner}/${repo.repo}`,
  });
  const installationId = String(input.payload.installation?.id ?? "").trim();
  const merged = Boolean(pull?.merged);
  const taskIds: string[] = [];

  for (const match of matches) {
    const db = createScopedDb(match.userId);
    if (installationId) {
      const installations = await db.listGithubInstallations();
      if (
        installations.length > 0 &&
        !installations.some(
          (installation) => installation.installationId === installationId,
        )
      ) {
        continue;
      }
    }
    const task = await db.getTask(match.id);
    if (!task) continue;
    if (
      task.repoFullName &&
      task.repoFullName.trim().toLowerCase() !== `${repo.owner}/${repo.repo}`.toLowerCase()
    ) {
      continue;
    }
    if (task.status === "done" || task.status === "canceled") {
      taskIds.push(task.id);
      continue;
    }

    const copy = draftRetroCopy({
      outcome: merged ? "merged" : "closed",
      intention: task.intention,
      ciFixes: task.loopAttempt ?? 0,
      reusedBranch: Boolean(task.headBranch && !task.headBranch.startsWith("busyboy/task-")),
    });
    await recordTaskRetro({
      userId: match.userId,
      taskId: task.id,
      projectId: task.projectId,
      prUrl: task.prUrl ?? prUrl,
      prNumber: task.prNumber ?? prNumber,
      repoFullName: task.repoFullName ?? repoFullName,
      outcome: merged ? "merged" : "closed",
      wentWell: copy.wentWell,
      rememberNext: copy.rememberNext,
    });
    await db.insertMemory({
      scope: task.projectId ? "project" : "global",
      projectId: task.projectId,
      content: `Retro (${merged ? "merged" : "closed"}): ${copy.wentWell} Remember: ${copy.rememberNext}`,
    });

    const structured = {
      outcome: merged
        ? "The pull request merged, and the retro is saved."
        : "The pull request closed without merging.",
      prUrl: task.prUrl ?? prUrl,
      prState: merged ? ("merged" as const) : ("closed" as const),
      ciState: task.ciState === "passing" ? ("passing" as const) : ("unknown" as const),
      next: merged ? null : "Start a new task if this work is still needed.",
      kind: merged ? ("done" as const) : ("needs_you" as const),
    };
    const chat = composeChatTaskResult(structured);

    if (merged) {
      await db.updateTask(task.id, {
        loopPhase: "retro",
        ciState: "passing",
      });
      await completeTaskAndFanOut(match.userId, task.id, chat, { allowUnmergedPr: true });
    } else {
      await db.updateTask(task.id, {
        status: "canceled",
        loopPhase: "retro",
        result: chat,
      });
    }

    await db.insertTaskEvent({
      taskId: task.id,
      type: merged ? "completed" : "canceled",
      payload: { prUrl: task.prUrl ?? prUrl, merged, retro: copy },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: chat,
      taskId: task.id,
      tainted: payloadHasExternalContent({ prUrl: task.prUrl ?? prUrl }),
      payload: { structured, retro: copy, prUrl: task.prUrl ?? prUrl },
    });
    taskIds.push(task.id);
  }

  return { handled: true, taskIds };
}
