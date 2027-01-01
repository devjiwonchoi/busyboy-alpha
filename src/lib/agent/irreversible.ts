import "server-only";

import { createScopedDb } from "../db/scoped";
import { githubApiFetch, GITHUB_API } from "../github-api";
import { resolveSandboxGithubToken } from "../github-app";
import { parseGithubPullUrl } from "../task-result";
import { withInReplyTo } from "../reply-progress";
import {
  isGithubMockEnabled,
  markGithubMockPullMerged,
  seedGithubMockPull,
} from "../github-mock";
import {
  cancelNeedsYouReminders,
  emitIrreversibleNeedsYou,
} from "../notifications/emit";

export const IRREVERSIBLE_TOOL_NAMES = [
  "merge_to_main",
  "delete_memory",
] as const;

export type IrreversibleAction = "merge_to_main" | "delete_memory";

export async function queueIrreversibleAction(input: {
  userId: string;
  action: IrreversibleAction;
  summary: string;
  args: Record<string, unknown>;
  inReplyTo?: string;
}) {
  const db = createScopedDb(input.userId);
  const card = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: input.summary,
    payload: input.inReplyTo
      ? withInReplyTo(input.inReplyTo, {
          irreversibleAction: input.action,
          irreversibleArgs: input.args,
          summary: input.summary,
          status: "needs_you",
        })
      : {
          irreversibleAction: input.action,
          irreversibleArgs: input.args,
          summary: input.summary,
          status: "needs_you",
        },
  });
  await emitIrreversibleNeedsYou({
    userId: input.userId,
    messageId: card.id,
    detail: input.summary,
  });
  return card;
}

export async function applyIrreversibleDecision(input: {
  userId: string;
  messageId: string;
  decision: "approve" | "hold" | "edit";
}) {
  const db = createScopedDb(input.userId);
  const message = await db.getMessage(input.messageId);
  if (!message || message.kind !== "confirmation") {
    throw new Error("Irreversible action not found");
  }
  const action = message.payload?.irreversibleAction;
  const args = (message.payload?.irreversibleArgs ?? {}) as Record<string, unknown>;
  if (action !== "merge_to_main" && action !== "delete_memory") {
    throw new Error("Irreversible action not found");
  }
  if (
    message.payload?.decision === "approve" ||
    message.payload?.decision === "hold" ||
    message.payload?.decision === "edit"
  ) {
    return message;
  }

  if (input.decision === "edit") {
    await db.updateMessagePayload(message.id, {
      ...(message.payload ?? {}),
      decision: "edit",
      status: "edit_requested",
    });
    await cancelNeedsYouReminders(input.userId, { messageId: message.id });
    return db.getMessage(message.id);
  }

  if (input.decision === "hold") {
    await db.updateMessagePayload(message.id, {
      ...(message.payload ?? {}),
      decision: "hold",
      status: "held",
    });
    await cancelNeedsYouReminders(input.userId, { messageId: message.id });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: "Held. The irreversible action will wait.",
    });
    return db.getMessage(message.id);
  }

  if (action === "delete_memory") {
    const memoryId = typeof args.memoryId === "string" ? args.memoryId : "";
    if (!memoryId) throw new Error("memoryId is required");
    const deleted = await db.deleteMemory(memoryId);
    if (!deleted) throw new Error("Memory not found");
  }

  if (action === "merge_to_main") {
    const prUrl = typeof args.prUrl === "string" ? args.prUrl : "";
    const parsed = parseGithubPullUrl(prUrl);
    if (!parsed) throw new Error("A GitHub pull request URL is required to merge.");
    if (isGithubMockEnabled()) {
      seedGithubMockPull({
        owner: parsed.owner,
        repo: parsed.repo,
        number: parsed.number,
        branch: `busyboy/pr-${parsed.number}`,
      });
      markGithubMockPullMerged({
        owner: parsed.owner,
        repo: parsed.repo,
        number: parsed.number,
        merged: true,
      });
    } else {
      const token = await resolveSandboxGithubToken({
        userId: input.userId,
        owner: parsed.owner,
        repo: parsed.repo,
      });
      if (!token) {
        throw new Error("GitHub write access is not available to merge this pull request.");
      }
      const response = await githubApiFetch(
        fetch,
        `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}/merge`,
        {
          method: "PUT",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "busyboy-alpha",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          body: JSON.stringify({ merge_method: "squash" }),
        },
      );
      if (!response.ok) {
        const text = await response.text();
        throw new Error(
          `GitHub merge failed (${response.status}): ${text.slice(0, 500) || response.statusText}`,
        );
      }
    }
  }

  await cancelNeedsYouReminders(input.userId, { messageId: message.id });
  await db.updateMessagePayload(message.id, {
    ...(message.payload ?? {}),
    decision: "approve",
    status: "approved",
  });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content:
      action === "merge_to_main"
        ? "Merged the pull request into main."
        : "Deleted the memory.",
  });
  return db.getMessage(message.id);
}
