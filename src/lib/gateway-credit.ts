import "server-only";

import { eq } from "drizzle-orm";
import { loadUserGatewayApiKey } from "./ai-gateway-key";
import { getDb } from "./db/client";
import { createScopedDb } from "./db/scoped";
import { user } from "./db/schema";
import { formatErrorForUser, isGatewayInsufficientFundsError } from "./format-error";
import {
  gatewayCreditRecovery,
  SHARED_GATEWAY_OWNER_NOTICE,
} from "./gateway-credit-copy";
import { emitUserEvent } from "./notifications/emit";
import { withInReplyTo } from "./reply-progress";
import { isOwnerEmail, ownerEmail } from "./shared-credit";
import { SHARED_CREDIT_SETTINGS_HREF } from "./shared-credit-copy";
import type { NeedsYouAction } from "./db/schema";

export {
  gatewayCreditRecovery,
  SHARED_GATEWAY_OWNER_NOTICE,
  SHARED_GATEWAY_UNAVAILABLE_MESSAGE,
  USER_GATEWAY_EMPTY_MESSAGE,
  USER_GATEWAY_TOPUP_HREF,
  USER_GATEWAY_TOPUP_LABEL,
} from "./gateway-credit-copy";

const OWNER_NOTICE_DEDUPE = "gateway_credit:shared-empty";

export async function userHasOwnGatewayKey(userId: string): Promise<boolean> {
  try {
    return Boolean(await loadUserGatewayApiKey(userId));
  } catch {
    return false;
  }
}

export async function gatewayCreditNeedsYouAction(
  userId: string,
): Promise<NeedsYouAction> {
  const { recovery } = await recoveryForUser(userId);
  return {
    label: recovery.label,
    kind:
      recovery.href === SHARED_CREDIT_SETTINGS_HREF ? "add_gateway_key" : "custom",
    payload: { href: recovery.href },
    reason: recovery.message,
    attempts: [],
  };
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function userIsOwner(userId: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return isOwnerEmail(rows[0]?.email);
}

async function recoveryForUser(userId: string) {
  const hasOwnKey = await userHasOwnGatewayKey(userId);
  return {
    hasOwnKey,
    recovery: gatewayCreditRecovery(hasOwnKey, await userIsOwner(userId)),
  };
}

export async function notifyOwnerSharedGatewayEmpty(): Promise<void> {
  const email = ownerEmail();
  if (!email) return;
  const ownerId = await findUserIdByEmail(email);
  if (!ownerId) return;
  await emitUserEvent(ownerId, {
    type: "gateway_credit",
    title: "Shared Gateway credit empty",
    detail: SHARED_GATEWAY_OWNER_NOTICE,
    reminder: false,
    dedupeKey: OWNER_NOTICE_DEDUPE,
  });
}

export async function insertGatewayCreditChatMessage(input: {
  userId: string;
  inReplyTo?: string | null;
  error?: unknown;
  tainted?: boolean;
  projectId?: string | null;
  thread?: "main" | "project";
}): Promise<void> {
  const { hasOwnKey, recovery } = await recoveryForUser(input.userId);
  const formatted = input.error ? formatErrorForUser(input.error) : null;
  await createScopedDb(input.userId).insertMessage({
    role: "assistant",
    kind: "error",
    content: recovery.message,
    tainted: input.tainted === true,
    projectId: input.projectId ?? null,
    thread: input.thread ?? (input.projectId ? "project" : "main"),
    payload: {
      ...(input.inReplyTo ? withInReplyTo(input.inReplyTo) : {}),
      gatewayInsufficientFunds: true,
      retryable: false,
      creditSource: recovery.creditSource,
      recoveryHref: recovery.href,
      recoveryLabel: recovery.label,
      errorName: formatted?.errorName ?? "GatewayInternalServerError",
      statusCode: formatted?.statusCode ?? 402,
      message: formatted?.message ?? recovery.message,
    },
  });
  if (!hasOwnKey) {
    await notifyOwnerSharedGatewayEmpty();
  }
}

export async function parkTaskForGatewayCredit(input: {
  userId: string;
  taskId: string;
}): Promise<void> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) return;
  const action = await gatewayCreditNeedsYouAction(input.userId);
  if (task.status === "needs_you" && task.needsYouAction?.label === action.label) {
    return;
  }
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
  const { emitTaskNeedsYou } = await import("./notifications/emit");
  const message = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: action.reason,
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
      recoveryExhausted: true,
      gatewayInsufficientFunds: true,
      retryable: false,
      needsYouAction: action,
      error: action.reason,
      recoveryHref: action.payload.href,
      recoveryLabel: action.label,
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
  if (!(await userHasOwnGatewayKey(input.userId))) {
    await notifyOwnerSharedGatewayEmpty();
  }
}

export function isNonRetryableGatewayCreditFailure(
  error: unknown,
): boolean {
  return isGatewayInsufficientFundsError(error);
}
