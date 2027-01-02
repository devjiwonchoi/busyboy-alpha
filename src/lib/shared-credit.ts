import "server-only";

import { eq, sql } from "drizzle-orm";
import {
  getCapturedUserGatewayApiKey,
  getCapturedUserGatewayUserId,
  loadUserGatewayApiKey,
} from "./ai-gateway-key";
import { getDb } from "./db/client";
import { createScopedDb } from "./db/scoped";
import { usageLogs, user } from "./db/schema";
import { allowedEmails } from "./env";
import {
  DEFAULT_SHARED_CREDIT_CAP_USD,
  SHARED_CREDIT_CAP_MESSAGE,
  SHARED_CREDIT_SETTINGS_HREF,
  SHARED_CREDIT_SETTINGS_LABEL,
  sharedCreditCapMessage,
} from "./shared-credit-copy";
import { getUsageContext } from "./usage-context";
import { getCachedOwnerGatewayApiKey } from "./owner-gateway-funding";
import type { NeedsYouAction } from "./db/schema";

export {
  DEFAULT_SHARED_CREDIT_CAP_USD,
  SHARED_CREDIT_CAP_MESSAGE,
  SHARED_CREDIT_SETTINGS_HREF,
  sharedCreditCapMessage,
};

export type CreditSource = "user" | "owner" | "shared";

export class SharedCreditCapError extends Error {
  readonly capUsd: number;

  constructor(capUsd = DEFAULT_SHARED_CREDIT_CAP_USD) {
    super(sharedCreditCapMessage(capUsd));
    this.name = "SharedCreditCapError";
    this.capUsd = capUsd;
  }
}

export function isSharedCreditCapError(error: unknown): error is SharedCreditCapError {
  if (error instanceof SharedCreditCapError) return true;
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const message = error instanceof Error ? error.message : "";
  return name === "SharedCreditCapError" || /included credit/i.test(message);
}

export function ownerEmail(): string | null {
  const explicit = process.env.BUSYBOY_OWNER_EMAIL?.trim().toLowerCase();
  if (explicit) return explicit;
  return allowedEmails()[0] ?? null;
}

export function isOwnerEmail(email: string | null | undefined): boolean {
  const owner = ownerEmail();
  if (!owner || !email) return false;
  return email.trim().toLowerCase() === owner;
}

export function sharedCreditCapUsd(override?: number | null): number {
  if (typeof override === "number" && Number.isFinite(override) && override >= 0) {
    return override;
  }
  const raw = process.env.BUSYBOY_SHARED_CREDIT_CAP_USD?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_SHARED_CREDIT_CAP_USD;
}

export function currentCreditSource(): CreditSource {
  if (getCapturedUserGatewayApiKey()) return "user";
  if (getCachedOwnerGatewayApiKey()) return "owner";
  return "shared";
}

export function sharedCreditNeedsYouAction(capUsd = DEFAULT_SHARED_CREDIT_CAP_USD): NeedsYouAction {
  return {
    label: SHARED_CREDIT_SETTINGS_LABEL,
    kind: "add_gateway_key",
    payload: { href: SHARED_CREDIT_SETTINGS_HREF },
    reason: sharedCreditCapMessage(capUsd),
    attempts: [],
  };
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

async function userHasOwnGatewayKey(userId: string): Promise<boolean> {
  if (getCapturedUserGatewayApiKey()) return true;
  try {
    return Boolean(await loadUserGatewayApiKey(userId));
  } catch {
    return false;
  }
}

export async function sharedCreditSpendUsd(userId: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({
      total: sql<number>`coalesce(sum(${usageLogs.costUsd}), 0)`,
    })
    .from(usageLogs)
    .where(
      sql`${usageLogs.userId} = ${userId} and coalesce(${usageLogs.creditSource}, 'shared') in ('shared', 'owner')`,
    );
  const total = Number(rows[0]?.total ?? 0);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export type SharedCreditStatus = {
  applies: boolean;
  spentUsd: number;
  capUsd: number;
  blocked: boolean;
};

export async function getSharedCreditStatus(userId: string): Promise<SharedCreditStatus> {
  const settings = await createScopedDb(userId).getUserSettings();
  const capUsd = sharedCreditCapUsd(settings?.sharedCreditCapUsd ?? null);
  const settledUsd = await sharedCreditSpendUsd(userId);
  if (await userHasOwnGatewayKey(userId)) {
    return { applies: false, spentUsd: settledUsd, capUsd, blocked: false };
  }
  const email = await loadUserEmail(userId);
  if (isOwnerEmail(email)) {
    return { applies: false, spentUsd: settledUsd, capUsd, blocked: false };
  }
  const { activeOwnerGatewayReservedUsd } = await import("./owner-gateway-budget");
  const spentUsd = settledUsd + (await activeOwnerGatewayReservedUsd(userId));
  return {
    applies: true,
    spentUsd,
    capUsd,
    blocked: spentUsd >= capUsd,
  };
}

export async function assertSharedCreditAvailable(userId: string): Promise<void> {
  const status = await getSharedCreditStatus(userId);
  if (status.blocked) {
    throw new SharedCreditCapError(status.capUsd);
  }
}

export async function assertSharedCreditForCurrentCall(): Promise<void> {
  const { prepareOwnerGatewayFunding } = await import("./owner-gateway-funding");
  const { assertOwnerGatewayBudgetForCurrentCall } = await import("./owner-gateway-budget");
  await prepareOwnerGatewayFunding();
  await assertOwnerGatewayBudgetForCurrentCall();
  const userId =
    getUsageContext()?.userId?.trim() || getCapturedUserGatewayUserId()?.trim() || "";
  if (!userId) return;
  await assertSharedCreditAvailable(userId);
}

export async function parkTaskForSharedCredit(input: {
  userId: string;
  taskId: string;
  capUsd?: number;
}): Promise<void> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) return;
  if (task.status === "needs_you" && task.needsYouAction?.kind === "add_gateway_key") {
    return;
  }
  const status = await getSharedCreditStatus(input.userId);
  const action = sharedCreditNeedsYouAction(input.capUsd ?? status.capUsd);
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
      sharedCreditCap: true,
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

export async function insertSharedCreditCapChatMessage(input: {
  userId: string;
  inReplyTo?: string | null;
  capUsd?: number;
}): Promise<void> {
  const status = input.capUsd
    ? { capUsd: input.capUsd }
    : await getSharedCreditStatus(input.userId);
  const content = sharedCreditCapMessage(status.capUsd);
  await createScopedDb(input.userId).insertMessage({
    role: "assistant",
    kind: "assistant",
    content,
    payload: {
      sharedCreditCap: true,
      settingsHref: SHARED_CREDIT_SETTINGS_HREF,
      ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
    },
  });
}
