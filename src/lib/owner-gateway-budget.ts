import "server-only";

import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getCapturedUserGatewayApiKey, getCapturedUserGatewayUserId } from "./ai-gateway-key";
import { getDb } from "./db/client";
import { ownerGatewayBudget, usageLogs, user } from "./db/schema";
import {
  getCachedOwnerGatewayApiKey,
  getCachedOwnerUserId,
  prepareOwnerGatewayFunding,
} from "./owner-gateway-funding";
import { isOwnerEmail } from "./shared-credit";
import { getUsageContext } from "./usage-context";

export const DEFAULT_OWNER_GATEWAY_CAP_USD = 300;
export const DEFAULT_OWNER_GATEWAY_ALERT_USD = 100;
export const DEFAULT_OWNER_GATEWAY_MIN_RESERVE_USD = 0.01;
export const DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS = 32_000;
export const DEFAULT_OWNER_GATEWAY_INPUT_USD_PER_TOKEN = 0.00001;
export const DEFAULT_OWNER_GATEWAY_OUTPUT_USD_PER_TOKEN = 0.00005;
export const OWNER_GATEWAY_RESERVATION_TTL_MS = 15 * 60_000;
export const OWNER_GATEWAY_BUDGET_ID = "owner";

const CREDITS_URL = "https://ai-gateway.vercel.sh/v1/credits";
const CREDITS_CACHE_MS = 60_000;
const CREDITS_TIMEOUT_MS = 2500;
const ALERT_CLAIM_MS = 2 * 60_000;

export class OwnerGatewayBudgetError extends Error {
  readonly capUsd: number;
  readonly spentUsd: number;

  constructor(capUsd: number, spentUsd: number) {
    super(ownerGatewayBudgetMessage(capUsd));
    this.name = "OwnerGatewayBudgetError";
    this.capUsd = capUsd;
    this.spentUsd = spentUsd;
  }
}

export function ownerGatewayBudgetMessage(capUsd = ownerGatewayCapUsd()): string {
  const amount = Number.isInteger(capUsd) ? String(capUsd) : capUsd.toFixed(2);
  return `BusyBoy's model budget of $${amount} is used up.`;
}

export function isOwnerGatewayBudgetError(
  error: unknown,
): error is OwnerGatewayBudgetError {
  if (error instanceof OwnerGatewayBudgetError) return true;
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const message = error instanceof Error ? error.message : "";
  return name === "OwnerGatewayBudgetError" || /model budget of \$/i.test(message);
}

function readUsdEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  return fallback;
}

export function ownerGatewayCapUsd(): number {
  return readUsdEnv("BUSYBOY_OWNER_GATEWAY_CAP_USD", DEFAULT_OWNER_GATEWAY_CAP_USD);
}

export function ownerGatewayAlertUsd(): number {
  return readUsdEnv("BUSYBOY_OWNER_GATEWAY_ALERT_USD", DEFAULT_OWNER_GATEWAY_ALERT_USD);
}

export function ownerGatewayMinReserveUsd(): number {
  const minimum = readUsdEnv(
    "BUSYBOY_OWNER_GATEWAY_MIN_RESERVE_USD",
    DEFAULT_OWNER_GATEWAY_MIN_RESERVE_USD,
  );
  return minimum > 0 ? minimum : DEFAULT_OWNER_GATEWAY_MIN_RESERVE_USD;
}

export function ownerGatewayMaxOutputTokens(): number {
  const raw = process.env.BUSYBOY_OWNER_GATEWAY_MAX_OUTPUT_TOKENS?.trim();
  if (!raw) return DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 1) return Math.floor(parsed);
  return DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
}

export function ownerGatewayInputUsdPerToken(): number {
  const price = readUsdEnv(
    "BUSYBOY_OWNER_GATEWAY_INPUT_USD_PER_TOKEN",
    DEFAULT_OWNER_GATEWAY_INPUT_USD_PER_TOKEN,
  );
  return price > 0 ? price : DEFAULT_OWNER_GATEWAY_INPUT_USD_PER_TOKEN;
}

export function ownerGatewayOutputUsdPerToken(): number {
  const price = readUsdEnv(
    "BUSYBOY_OWNER_GATEWAY_OUTPUT_USD_PER_TOKEN",
    DEFAULT_OWNER_GATEWAY_OUTPUT_USD_PER_TOKEN,
  );
  return price > 0 ? price : DEFAULT_OWNER_GATEWAY_OUTPUT_USD_PER_TOKEN;
}

type CreditsCache = {
  fetchedAt: number;
  totalUsed: number;
};

const creditsState = globalThis as unknown as {
  busyboyGatewayCredits?: CreditsCache;
  busyboyGatewayCreditsFetch?: typeof fetch;
};

export function setGatewayCreditsFetchForTests(fetchFn: typeof fetch | undefined): void {
  if (fetchFn) creditsState.busyboyGatewayCreditsFetch = fetchFn;
  else delete creditsState.busyboyGatewayCreditsFetch;
  delete creditsState.busyboyGatewayCredits;
}

export function resetOwnerGatewayBudgetForTests(): void {
  delete creditsState.busyboyGatewayCredits;
  delete creditsState.busyboyGatewayCreditsFetch;
}

function asUsd(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function currentCallerIsOwner(): Promise<boolean> {
  const userId =
    getUsageContext()?.userId?.trim() || getCapturedUserGatewayUserId()?.trim() || "";
  if (!userId) return false;
  const ownerUserId = getCachedOwnerUserId();
  if (ownerUserId && ownerUserId === userId) return true;
  const db = await getDb();
  const rows = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return isOwnerEmail(rows[0]?.email);
}

export async function callUsesOwnerGatewayKey(): Promise<boolean> {
  await prepareOwnerGatewayFunding();
  if (!getCachedOwnerGatewayApiKey()) return false;
  if (getCapturedUserGatewayApiKey()) return currentCallerIsOwner();
  return true;
}

export async function recordedOwnerGatewaySpendUsd(): Promise<number> {
  await prepareOwnerGatewayFunding();
  const ownerUserId = getCachedOwnerUserId();
  const db = await getDb();
  const rows = await db
    .select({
      total: sql<number>`coalesce(sum(${usageLogs.costUsd}), 0)`,
    })
    .from(usageLogs)
    .where(
      ownerUserId
        ? sql`${usageLogs.creditSource} = 'owner' or (${usageLogs.creditSource} = 'user' and ${usageLogs.userId} = ${ownerUserId})`
        : sql`${usageLogs.creditSource} = 'owner'`,
    );
  return asUsd(rows[0]?.total);
}

async function fetchGatewayTotalUsed(apiKey: string): Promise<number | null> {
  const cached = creditsState.busyboyGatewayCredits;
  if (cached && Date.now() - cached.fetchedAt < CREDITS_CACHE_MS) {
    return cached.totalUsed;
  }
  const fetchFn = creditsState.busyboyGatewayCreditsFetch ?? fetch;
  if (process.env.VITEST === "true" && !creditsState.busyboyGatewayCreditsFetch) {
    return cached?.totalUsed ?? null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CREDITS_TIMEOUT_MS);
  try {
    const response = await fetchFn(CREDITS_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });
    if (!response.ok) return cached?.totalUsed ?? null;
    const body = (await response.json()) as { total_used?: unknown };
    const totalUsed = Number(body.total_used);
    if (!Number.isFinite(totalUsed) || totalUsed < 0) return cached?.totalUsed ?? null;
    creditsState.busyboyGatewayCredits = { fetchedAt: Date.now(), totalUsed };
    return totalUsed;
  } catch {
    return cached?.totalUsed ?? null;
  } finally {
    clearTimeout(timer);
  }
}

export type OwnerGatewaySpendSnapshot = {
  spentUsd: number;
  recordedUsd: number;
  gatewayDeltaUsd: number;
  baselineTotalUsed: number | null;
  gatewayTotalUsed: number | null;
  capUsd: number;
  alertThresholdUsd: number;
};

async function readBudgetRow() {
  const db = await getDb();
  const rows = await db
    .select()
    .from(ownerGatewayBudget)
    .where(eq(ownerGatewayBudget.id, OWNER_GATEWAY_BUDGET_ID))
    .limit(1);
  return rows[0] ?? null;
}

async function upsertBudgetRow(snapshot: OwnerGatewaySpendSnapshot): Promise<void> {
  const db = await getDb();
  await db
    .insert(ownerGatewayBudget)
    .values({
      id: OWNER_GATEWAY_BUDGET_ID,
      spentUsd: snapshot.spentUsd,
      recordedUsd: snapshot.recordedUsd,
      gatewayDeltaUsd: snapshot.gatewayDeltaUsd,
      baselineTotalUsed: snapshot.baselineTotalUsed,
      gatewayTotalUsed: snapshot.gatewayTotalUsed,
      capUsd: snapshot.capUsd,
      alertThresholdUsd: snapshot.alertThresholdUsd,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: ownerGatewayBudget.id,
      set: {
        spentUsd: snapshot.spentUsd,
        recordedUsd: snapshot.recordedUsd,
        gatewayDeltaUsd: snapshot.gatewayDeltaUsd,
        baselineTotalUsed: snapshot.baselineTotalUsed,
        gatewayTotalUsed: snapshot.gatewayTotalUsed,
        capUsd: snapshot.capUsd,
        alertThresholdUsd: snapshot.alertThresholdUsd,
        updatedAt: new Date(),
      },
    });
}

export async function refreshOwnerGatewaySpend(): Promise<OwnerGatewaySpendSnapshot> {
  await prepareOwnerGatewayFunding();
  const recordedUsd = await recordedOwnerGatewaySpendUsd();
  const existing = await readBudgetRow();
  let baselineTotalUsed =
    existing?.baselineTotalUsed == null ? null : Number(existing.baselineTotalUsed);
  let gatewayTotalUsed =
    existing?.gatewayTotalUsed == null ? null : Number(existing.gatewayTotalUsed);
  const apiKey = getCachedOwnerGatewayApiKey();
  if (apiKey) {
    const totalUsed = await fetchGatewayTotalUsed(apiKey);
    if (totalUsed != null) {
      gatewayTotalUsed = totalUsed;
      if (baselineTotalUsed == null) baselineTotalUsed = totalUsed;
    }
  }
  const gatewayDeltaUsd =
    baselineTotalUsed != null && gatewayTotalUsed != null
      ? Math.max(0, gatewayTotalUsed - baselineTotalUsed)
      : 0;
  const snapshot: OwnerGatewaySpendSnapshot = {
    spentUsd: Math.max(recordedUsd, gatewayDeltaUsd),
    recordedUsd,
    gatewayDeltaUsd,
    baselineTotalUsed,
    gatewayTotalUsed,
    capUsd: ownerGatewayCapUsd(),
    alertThresholdUsd: ownerGatewayAlertUsd(),
  };
  await upsertBudgetRow(snapshot);
  return snapshot;
}

function alertPayload(input: {
  event: string;
  spentUsd: number;
  thresholdUsd: number;
  capUsd: number;
  test: boolean;
}): string {
  return JSON.stringify({
    event: input.event,
    spent_usd: input.spentUsd,
    threshold_usd: input.thresholdUsd,
    cap_usd: input.capUsd,
    test: input.test,
  });
}

export function signSpendAlert(rawBody: string, secret: string, unixSeconds: number): string {
  const digest = createHmac("sha256", secret)
    .update(`${unixSeconds}.${rawBody}`)
    .digest("hex");
  return `t=${unixSeconds},v1=${digest}`;
}

async function postSpendAlert(input: {
  event: string;
  spentUsd: number;
  thresholdUsd: number;
  capUsd: number;
  test: boolean;
}): Promise<boolean> {
  const url = process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_URL?.trim();
  const secret = process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_SECRET?.trim();
  if (!url || !secret) return false;
  const rawBody = alertPayload(input);
  const unixSeconds = Math.floor(Date.now() / 1000);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-BusyBoy-Signature": signSpendAlert(rawBody, secret, unixSeconds),
      },
      body: rawBody,
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function claimAlert(column: "alertUsdClaimedAt" | "alertCapClaimedAt"): Promise<boolean> {
  const db = await getDb();
  const claimedColumn =
    column === "alertUsdClaimedAt"
      ? ownerGatewayBudget.alertUsdClaimedAt
      : ownerGatewayBudget.alertCapClaimedAt;
  const sentColumn =
    column === "alertUsdClaimedAt"
      ? ownerGatewayBudget.alertUsdSentAt
      : ownerGatewayBudget.alertCapSentAt;
  const staleBefore = new Date(Date.now() - ALERT_CLAIM_MS);
  const updated = await db
    .update(ownerGatewayBudget)
    .set({ [column]: new Date() })
    .where(
      sql`${ownerGatewayBudget.id} = ${OWNER_GATEWAY_BUDGET_ID}
        and ${sentColumn} is null
        and (${claimedColumn} is null or ${claimedColumn} < ${staleBefore})`,
    )
    .returning({ id: ownerGatewayBudget.id });
  return updated.length > 0;
}

async function markAlertSent(column: "alertUsdSentAt" | "alertCapSentAt"): Promise<void> {
  const db = await getDb();
  await db
    .update(ownerGatewayBudget)
    .set({ [column]: new Date() })
    .where(eq(ownerGatewayBudget.id, OWNER_GATEWAY_BUDGET_ID));
}

async function releaseAlertClaim(
  column: "alertUsdClaimedAt" | "alertCapClaimedAt",
): Promise<void> {
  const db = await getDb();
  await db
    .update(ownerGatewayBudget)
    .set({ [column]: null })
    .where(eq(ownerGatewayBudget.id, OWNER_GATEWAY_BUDGET_ID));
}

export async function deliverOwnerGatewaySpendAlerts(
  snapshot?: OwnerGatewaySpendSnapshot,
): Promise<void> {
  try {
    const current = snapshot ?? (await refreshOwnerGatewaySpend());
    if (current.spentUsd >= current.alertThresholdUsd) {
      const claimed = await claimAlert("alertUsdClaimedAt");
      if (claimed) {
        const sent = await postSpendAlert({
          event: "spend_threshold",
          spentUsd: current.spentUsd,
          thresholdUsd: current.alertThresholdUsd,
          capUsd: current.capUsd,
          test: false,
        });
        if (sent) await markAlertSent("alertUsdSentAt");
        else await releaseAlertClaim("alertUsdClaimedAt");
      }
    }
    if (current.spentUsd >= current.capUsd) {
      const claimed = await claimAlert("alertCapClaimedAt");
      if (claimed) {
        const sent = await postSpendAlert({
          event: "spend_cap",
          spentUsd: current.spentUsd,
          thresholdUsd: current.capUsd,
          capUsd: current.capUsd,
          test: false,
        });
        if (sent) await markAlertSent("alertCapSentAt");
        else await releaseAlertClaim("alertCapClaimedAt");
      }
    }
  } catch (error) {
    console.error("[busyboy] Owner gateway spend alert failed", error);
  }
}

export async function sendOwnerGatewaySpendTestAlert(): Promise<{
  sent: boolean;
  spentUsd: number;
}> {
  const snapshot = await refreshOwnerGatewaySpend();
  const sent = await postSpendAlert({
    event: "spend_test",
    spentUsd: snapshot.spentUsd,
    thresholdUsd: snapshot.alertThresholdUsd,
    capUsd: snapshot.capUsd,
    test: true,
  });
  return { sent, spentUsd: snapshot.spentUsd };
}

function executeRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: Array<Record<string, unknown>> }).rows;
  }
  return [];
}

export async function expireStaleOwnerGatewayReservations(now = new Date()): Promise<void> {
  const db = await getDb();
  await db.execute(sql`
    WITH expired AS (
      DELETE FROM owner_gateway_reservations
      WHERE expires_at <= ${now}
      RETURNING user_id, reserved_usd, applies_user_cap
    ),
    aggregate_release AS (
      UPDATE owner_gateway_budget
      SET reserved_usd = greatest(
        0,
        reserved_usd - coalesce((SELECT sum(reserved_usd) FROM expired), 0)
      )
      WHERE id = ${OWNER_GATEWAY_BUDGET_ID}
      RETURNING id
    )
    UPDATE owner_gateway_user_budget AS held
    SET reserved_usd = greatest(0, held.reserved_usd - expired_users.total),
        updated_at = now()
    FROM (
      SELECT user_id, sum(reserved_usd) AS total
      FROM expired
      WHERE applies_user_cap = true
      GROUP BY user_id
    ) AS expired_users
    WHERE held.user_id = expired_users.user_id
      AND EXISTS (SELECT 1 FROM aggregate_release)
  `);
}

export async function activeOwnerGatewayReservedUsd(userId?: string): Promise<number> {
  await expireStaleOwnerGatewayReservations();
  const db = await getDb();
  const result = userId
    ? await db.execute(sql`
        SELECT reserved_usd AS reserved
        FROM owner_gateway_user_budget
        WHERE user_id = ${userId}
      `)
    : await db.execute(sql`
        SELECT reserved_usd AS reserved
        FROM owner_gateway_budget
        WHERE id = ${OWNER_GATEWAY_BUDGET_ID}
      `);
  return asUsd(executeRows(result)[0]?.reserved);
}

async function currentUserCapApplies(userId: string): Promise<boolean> {
  if (!userId) return false;
  const { getSharedCreditStatus } = await import("./shared-credit");
  const status = await getSharedCreditStatus(userId);
  return status.applies;
}

async function syncOwnerGatewayUserSpend(userId: string, spentUsd: number): Promise<void> {
  if (!userId) return;
  const db = await getDb();
  await db.execute(sql`
    INSERT INTO owner_gateway_user_budget (user_id, spent_usd, reserved_usd, updated_at)
    VALUES (${userId}, ${spentUsd}, 0, now())
    ON CONFLICT (user_id) DO UPDATE
    SET spent_usd = greatest(owner_gateway_user_budget.spent_usd, excluded.spent_usd),
        updated_at = now()
  `);
}

function estimateInputTokens(value: unknown): number {
  if (value == null) return 1;
  if (typeof value === "string") return Math.max(1, Math.ceil(value.length / 4));
  try {
    return Math.max(1, Math.ceil(JSON.stringify(value).length / 4));
  } catch {
    return 1;
  }
}

function callInputTokens(args: unknown[]): number {
  const options = args[0];
  if (!options || typeof options !== "object") return 1;
  const record = options as { prompt?: unknown; messages?: unknown; input?: unknown };
  return estimateInputTokens(record.prompt ?? record.messages ?? record.input ?? options);
}

function explicitOutputTokens(args: unknown[]): number | null {
  const options = args[0];
  if (!options || typeof options !== "object") return null;
  const current = (options as { maxOutputTokens?: unknown }).maxOutputTokens;
  if (typeof current === "number" && Number.isFinite(current) && current > 0) {
    return Math.floor(current);
  }
  return null;
}

function reservationUsd(inputTokens: number, outputTokens: number): number {
  const estimate =
    inputTokens * ownerGatewayInputUsdPerToken() +
    outputTokens * ownerGatewayOutputUsdPerToken();
  return Math.max(ownerGatewayMinReserveUsd(), estimate);
}

function affordableOutputTokens(remainingUsd: number, inputTokens: number): number {
  const inputCost = inputTokens * ownerGatewayInputUsdPerToken();
  const leftover = remainingUsd - inputCost;
  if (leftover <= 0) return 0;
  return Math.max(0, Math.floor(leftover / ownerGatewayOutputUsdPerToken()));
}

export type OwnerGatewayCallPlan = {
  reservationUsd: number;
  maxOutputTokens: number | null;
  clampOutput: boolean;
};

export async function planOwnerGatewayCall(args: unknown[]): Promise<OwnerGatewayCallPlan | null> {
  await prepareOwnerGatewayFunding();
  if (!(await callUsesOwnerGatewayKey())) return null;

  let snapshot: OwnerGatewaySpendSnapshot;
  try {
    snapshot = await refreshOwnerGatewaySpend();
  } catch (error) {
    console.error("[busyboy] Failed to read owner gateway spend", error);
    throw new OwnerGatewayBudgetError(ownerGatewayCapUsd(), ownerGatewayCapUsd());
  }
  void deliverOwnerGatewaySpendAlerts(snapshot);
  await expireStaleOwnerGatewayReservations();

  const userId =
    getUsageContext()?.userId?.trim() || getCapturedUserGatewayUserId()?.trim() || "";
  const appliesUserCap = await currentUserCapApplies(userId);
  const { sharedCreditSpendUsd, sharedCreditCapUsd, SharedCreditCapError } = await import(
    "./shared-credit"
  );
  const userSpent = appliesUserCap ? await sharedCreditSpendUsd(userId) : 0;
  if (appliesUserCap) await syncOwnerGatewayUserSpend(userId, userSpent);
  const userCap = appliesUserCap
    ? sharedCreditCapUsd(
        (await (await import("./db/scoped")).createScopedDb(userId).getUserSettings())
          ?.sharedCreditCapUsd ?? null,
      )
    : 0;
  const aggregateRemaining =
    snapshot.capUsd - snapshot.spentUsd - (await activeOwnerGatewayReservedUsd());
  const userRemaining = appliesUserCap
    ? userCap - userSpent - (await activeOwnerGatewayReservedUsd(userId))
    : aggregateRemaining;
  const remaining = Math.min(aggregateRemaining, userRemaining);
  const minimum = ownerGatewayMinReserveUsd();
  if (remaining < minimum) {
    if (aggregateRemaining < minimum) {
      throw new OwnerGatewayBudgetError(snapshot.capUsd, snapshot.spentUsd);
    }
    throw new SharedCreditCapError(userCap);
  }

  const inputTokens = callInputTokens(args);
  const explicit = explicitOutputTokens(args);
  const keylessCeiling = ownerGatewayMaxOutputTokens();
  if (!appliesUserCap) {
    const outputTokens = explicit ?? keylessCeiling;
    return {
      reservationUsd: Math.min(remaining, reservationUsd(inputTokens, outputTokens)),
      maxOutputTokens: explicit,
      clampOutput: false,
    };
  }

  const affordable = affordableOutputTokens(remaining, inputTokens);
  if (affordable < 1) {
    if (aggregateRemaining < minimum) {
      throw new OwnerGatewayBudgetError(snapshot.capUsd, snapshot.spentUsd);
    }
    throw new SharedCreditCapError(userCap);
  }
  const requested = explicit ?? keylessCeiling;
  const ceiling = Math.min(requested, affordable);
  return {
    reservationUsd: Math.min(remaining, reservationUsd(inputTokens, ceiling)),
    maxOutputTokens: ceiling,
    clampOutput: true,
  };
}

export function applyOwnerGatewayCallPlan(args: unknown[], plan: OwnerGatewayCallPlan | null): unknown[] {
  if (!plan?.clampOutput || plan.maxOutputTokens == null) return args;
  const options = args[0];
  if (!options || typeof options !== "object") return args;
  return [
    { ...(options as Record<string, unknown>), maxOutputTokens: plan.maxOutputTokens },
    ...args.slice(1),
  ];
}

export async function reserveOwnerGatewayBudgetForCurrentCall(
  amountUsd = ownerGatewayMinReserveUsd(),
): Promise<string | null> {
  await prepareOwnerGatewayFunding();
  if (!(await callUsesOwnerGatewayKey())) return null;

  let snapshot: OwnerGatewaySpendSnapshot;
  try {
    snapshot = await refreshOwnerGatewaySpend();
  } catch (error) {
    console.error("[busyboy] Failed to read owner gateway spend", error);
    throw new OwnerGatewayBudgetError(ownerGatewayCapUsd(), ownerGatewayCapUsd());
  }
  void deliverOwnerGatewaySpendAlerts(snapshot);

  const userId =
    getUsageContext()?.userId?.trim() || getCapturedUserGatewayUserId()?.trim() || "";
  const appliesUserCap = await currentUserCapApplies(userId);
  const { sharedCreditSpendUsd, sharedCreditCapUsd, SharedCreditCapError } = await import(
    "./shared-credit"
  );
  const userSpent = appliesUserCap ? await sharedCreditSpendUsd(userId) : 0;
  if (appliesUserCap) await syncOwnerGatewayUserSpend(userId, userSpent);
  const userCap = appliesUserCap
    ? sharedCreditCapUsd(
        (await (await import("./db/scoped")).createScopedDb(userId).getUserSettings())
          ?.sharedCreditCapUsd ?? null,
      )
    : 0;
  const amount = Math.max(ownerGatewayMinReserveUsd(), amountUsd);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + OWNER_GATEWAY_RESERVATION_TTL_MS);
  await expireStaleOwnerGatewayReservations();
  if (appliesUserCap) {
    const db = await getDb();
    await db.execute(sql`
      INSERT INTO owner_gateway_user_budget (user_id, spent_usd, reserved_usd, updated_at)
      VALUES (${userId}, ${userSpent}, 0, now())
      ON CONFLICT (user_id) DO NOTHING
    `);
  }
  const db = await getDb();
  const inserted = await db.execute(sql`
    SELECT reserve_owner_gateway_budget(
      ${id},
      ${userId},
      ${amount},
      ${appliesUserCap},
      ${snapshot.capUsd},
      ${userCap},
      ${expiresAt}
    ) AS id
  `);
  const reservedId = executeRows(inserted)[0]?.id;
  if (typeof reservedId !== "string" || !reservedId) {
    const reserved = await activeOwnerGatewayReservedUsd();
    if (snapshot.spentUsd + reserved + amount > snapshot.capUsd) {
      throw new OwnerGatewayBudgetError(snapshot.capUsd, snapshot.spentUsd + reserved);
    }
    throw new SharedCreditCapError(userCap);
  }
  return id;
}

export async function releaseOwnerGatewayReservation(id: string | null | undefined): Promise<void> {
  const reservationId = id?.trim();
  if (!reservationId) return;
  try {
    const db = await getDb();
    await db.execute(sql`
      WITH released AS (
        DELETE FROM owner_gateway_reservations
        WHERE id = ${reservationId}
        RETURNING user_id, reserved_usd, applies_user_cap
      ),
      aggregate_release AS (
        UPDATE owner_gateway_budget
        SET reserved_usd = greatest(
          0,
          reserved_usd - coalesce((SELECT reserved_usd FROM released), 0)
        )
        WHERE id = ${OWNER_GATEWAY_BUDGET_ID}
          AND EXISTS (SELECT 1 FROM released)
        RETURNING id
      )
      UPDATE owner_gateway_user_budget
      SET reserved_usd = greatest(
            0,
            reserved_usd - coalesce((SELECT reserved_usd FROM released), 0)
          ),
          updated_at = now()
      WHERE user_id = (SELECT user_id FROM released)
        AND (SELECT applies_user_cap FROM released) = true
        AND EXISTS (SELECT 1 FROM aggregate_release)
    `);
  } catch (error) {
    console.error("[busyboy] Failed to release owner gateway reservation", error);
  }
}

export async function withOwnerGatewayReservation<T>(
  work: (maxOutputTokens: number | null) => Promise<T>,
  args: unknown[] = [],
): Promise<T> {
  const plan = await planOwnerGatewayCall(args);
  const reservationId = plan
    ? await reserveOwnerGatewayBudgetForCurrentCall(plan.reservationUsd)
    : null;
  try {
    return await work(plan?.clampOutput ? plan.maxOutputTokens : null);
  } finally {
    await releaseOwnerGatewayReservation(reservationId);
  }
}

export async function assertOwnerGatewayBudgetForCurrentCall(): Promise<void> {
  await prepareOwnerGatewayFunding();
  if (!(await callUsesOwnerGatewayKey())) return;
  let snapshot: OwnerGatewaySpendSnapshot;
  try {
    snapshot = await refreshOwnerGatewaySpend();
  } catch (error) {
    console.error("[busyboy] Failed to read owner gateway spend", error);
    throw new OwnerGatewayBudgetError(ownerGatewayCapUsd(), ownerGatewayCapUsd());
  }
  void deliverOwnerGatewaySpendAlerts(snapshot);
  const reservedUsd = await activeOwnerGatewayReservedUsd();
  if (snapshot.spentUsd + reservedUsd >= snapshot.capUsd) {
    throw new OwnerGatewayBudgetError(snapshot.capUsd, snapshot.spentUsd + reservedUsd);
  }
}

export async function noteOwnerGatewaySpendRecorded(): Promise<void> {
  try {
    if (!getCachedOwnerGatewayApiKey()) return;
    const snapshot = await refreshOwnerGatewaySpend();
    const userId =
      getUsageContext()?.userId?.trim() || getCapturedUserGatewayUserId()?.trim() || "";
    if (userId && (await currentUserCapApplies(userId))) {
      const { sharedCreditSpendUsd } = await import("./shared-credit");
      await syncOwnerGatewayUserSpend(userId, await sharedCreditSpendUsd(userId));
    }
    void deliverOwnerGatewaySpendAlerts(snapshot);
  } catch (error) {
    console.error("[busyboy] Failed to refresh owner gateway spend", error);
  }
}
