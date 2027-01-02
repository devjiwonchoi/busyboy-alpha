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
export const DEFAULT_OWNER_GATEWAY_RESERVE_USD = 1;
export const DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS = 4000;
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

export function ownerGatewayReserveUsd(): number {
  return readUsdEnv("BUSYBOY_OWNER_GATEWAY_RESERVE_USD", DEFAULT_OWNER_GATEWAY_RESERVE_USD);
}

export function ownerGatewayMaxOutputTokens(): number {
  const raw = process.env.BUSYBOY_OWNER_GATEWAY_MAX_OUTPUT_TOKENS?.trim();
  if (!raw) return DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 1) return Math.floor(parsed);
  return DEFAULT_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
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
    DELETE FROM owner_gateway_reservations
    WHERE expires_at <= ${now}
  `);
}

export async function activeOwnerGatewayReservedUsd(userId?: string): Promise<number> {
  await expireStaleOwnerGatewayReservations();
  const db = await getDb();
  const result = userId
    ? await db.execute(sql`
        SELECT coalesce(sum(reserved_usd), 0) AS reserved
        FROM owner_gateway_reservations
        WHERE expires_at > now()
          AND applies_user_cap = true
          AND user_id = ${userId}
      `)
    : await db.execute(sql`
        SELECT coalesce(sum(reserved_usd), 0) AS reserved
        FROM owner_gateway_reservations
        WHERE expires_at > now()
      `);
  return asUsd(executeRows(result)[0]?.reserved);
}

async function currentUserCapApplies(userId: string): Promise<boolean> {
  if (!userId) return false;
  const { getSharedCreditStatus } = await import("./shared-credit");
  const status = await getSharedCreditStatus(userId);
  return status.applies;
}

export async function reserveOwnerGatewayBudgetForCurrentCall(): Promise<string | null> {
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
  const userCap = appliesUserCap
    ? sharedCreditCapUsd(
        (await (await import("./db/scoped")).createScopedDb(userId).getUserSettings())
          ?.sharedCreditCapUsd ?? null,
      )
    : 0;
  const amount = ownerGatewayReserveUsd();
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + OWNER_GATEWAY_RESERVATION_TTL_MS);
  await expireStaleOwnerGatewayReservations();
  const db = await getDb();
  const inserted = await db.execute(sql`
    WITH locked AS (
      UPDATE owner_gateway_budget
      SET updated_at = now()
      WHERE id = ${OWNER_GATEWAY_BUDGET_ID}
      RETURNING spent_usd
    )
    INSERT INTO owner_gateway_reservations (
      id, user_id, reserved_usd, applies_user_cap, expires_at
    )
    SELECT
      ${id},
      ${userId},
      ${amount},
      ${appliesUserCap},
      ${expiresAt}
    FROM locked
    WHERE locked.spent_usd + coalesce((
      SELECT sum(reserved_usd)
      FROM owner_gateway_reservations
      WHERE expires_at > now()
    ), 0) + ${amount} <= ${snapshot.capUsd}
    AND (
      ${appliesUserCap} = false
      OR ${userSpent} + coalesce((
        SELECT sum(reserved_usd)
        FROM owner_gateway_reservations
        WHERE expires_at > now()
          AND applies_user_cap = true
          AND user_id = ${userId}
      ), 0) + ${amount} <= ${userCap}
    )
    RETURNING id
  `);
  if (executeRows(inserted).length === 0) {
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
      DELETE FROM owner_gateway_reservations
      WHERE id = ${reservationId}
    `);
  } catch (error) {
    console.error("[busyboy] Failed to release owner gateway reservation", error);
  }
}

export async function withOwnerGatewayReservation<T>(work: () => Promise<T>): Promise<T> {
  const reservationId = await reserveOwnerGatewayBudgetForCurrentCall();
  try {
    return await work();
  } finally {
    await releaseOwnerGatewayReservation(reservationId);
  }
}

export function boundOwnerGatewayCallArgs(args: unknown[]): unknown[] {
  const options = args[0];
  if (!options || typeof options !== "object") return args;
  const bound = ownerGatewayMaxOutputTokens();
  const current = (options as { maxOutputTokens?: unknown }).maxOutputTokens;
  if (typeof current === "number" && Number.isFinite(current) && current > 0 && current <= bound) {
    return args;
  }
  return [{ ...(options as Record<string, unknown>), maxOutputTokens: bound }, ...args.slice(1)];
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
    void deliverOwnerGatewaySpendAlerts(snapshot);
  } catch (error) {
    console.error("[busyboy] Failed to refresh owner gateway spend", error);
  }
}
