import "server-only";

import { applyConfirmation, claimApprovedTaskRetry } from "@/lib/agent/main";
import { applyIrreversibleDecision } from "@/lib/agent/irreversible";
import { startApprovedTask } from "@/lib/agent/start-task";
import { applyConnectorActionDecision } from "@/lib/connectors/actions";
import { applyProjectPlanConfirmation } from "@/lib/projects";
import { createScopedDb } from "@/lib/db/scoped";
import { isGitHubAppConfigured } from "@/lib/env";
import { isGithubMockEnabled } from "@/lib/github-mock";
import {
  parseNeedsYouAction,
  type NeedsYouAction,
} from "@/lib/needs-you-action";
import { scheduleBackground } from "@/lib/schedule";

export class NeedsYouActionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "NeedsYouActionError";
    this.status = status;
  }
}

function stringField(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function markDecision(
  userId: string,
  messageId: string,
  decision: "approve" | "edit",
) {
  const db = createScopedDb(userId);
  const message = await db.getMessage(messageId);
  if (!message) throw new NeedsYouActionError("Decision not found", 404);
  await db.updateMessagePayload(messageId, {
    ...((message.payload as Record<string, unknown> | null) ?? {}),
    decision,
    status: decision === "approve" ? "approved" : "edit",
  });
}

export async function executeNeedsYouDecision(input: {
  userId: string;
  messageId: string;
  decision: "approve" | "edit";
}): Promise<{ redirect?: string }> {
  const db = createScopedDb(input.userId);
  const message = await db.getMessage(input.messageId);
  if (!message || message.kind !== "confirmation") {
    throw new NeedsYouActionError("Decision not found", 404);
  }
  const payload = (message.payload as Record<string, unknown> | null) ?? {};
  if (typeof payload.decision === "string") {
    throw new NeedsYouActionError("That decision is already answered", 409);
  }
  const action = parseNeedsYouAction(payload.needsYouAction);
  if (!action) {
    throw new NeedsYouActionError("This card has no needs-you action", 400);
  }

  if (input.decision === "edit") {
    await markDecision(input.userId, input.messageId, "edit");
    if (message.taskId) {
      await db.updateTask(message.taskId, {
        status: "needs_you",
        editRequested: true,
      });
    }
    return {};
  }

  const result = await executeNeedsYouAction(input.userId, action, message.taskId);
  await markDecision(input.userId, input.messageId, "approve");
  return result;
}

async function executeNeedsYouAction(
  userId: string,
  action: NeedsYouAction,
  taskId: string | null,
): Promise<{ redirect?: string }> {
  switch (action.type) {
    case "reconnect_github": {
      if (isGithubMockEnabled()) {
        if (taskId) {
          const db = createScopedDb(userId);
          await db.insertMessage({
            role: "assistant",
            kind: "status",
            content: "Reconnecting GitHub",
            taskId,
            payload: { recoveryState: "recovering", taskId },
          });
        }
        return {};
      }
      if (!isGitHubAppConfigured()) {
        throw new NeedsYouActionError("GitHub App is not configured", 503);
      }
      return { redirect: "/api/github/install" };
    }
    case "retry_task": {
      const id = stringField(action.payload, "taskId") ?? taskId;
      if (!id) throw new NeedsYouActionError("retry_task needs a taskId");
      await claimApprovedTaskRetry(userId, id);
      scheduleBackground(async () => {
        try {
          await startApprovedTask(userId, id);
        } catch (error) {
          console.error("[busyboy] Needs-you retry failed", error);
        }
      });
      return {};
    }
    case "confirm_task": {
      const id = stringField(action.payload, "taskId") ?? taskId;
      if (!id) throw new NeedsYouActionError("confirm_task needs a taskId");
      await applyConfirmation(userId, id, "approve");
      return {};
    }
    case "confirm_plan": {
      const planId = stringField(action.payload, "planId");
      if (!planId) throw new NeedsYouActionError("confirm_plan needs a planId");
      await applyProjectPlanConfirmation(userId, planId, "approve");
      return {};
    }
    case "confirm_connector": {
      const actionId = stringField(action.payload, "actionId");
      if (!actionId) {
        throw new NeedsYouActionError("confirm_connector needs an actionId");
      }
      await applyConnectorActionDecision({
        userId,
        actionId,
        decision: "approve",
      });
      return {};
    }
    case "confirm_irreversible": {
      const messageId = stringField(action.payload, "messageId");
      if (!messageId) {
        throw new NeedsYouActionError("confirm_irreversible needs a messageId");
      }
      await applyIrreversibleDecision({
        userId,
        messageId,
        decision: "approve",
      });
      return {};
    }
    default:
      throw new NeedsYouActionError(`Unknown needs-you action type: ${action.type}`);
  }
}
