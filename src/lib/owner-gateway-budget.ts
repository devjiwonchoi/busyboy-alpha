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
  if (snapshot.spentUsd >= snapshot.capUsd) {
    throw new OwnerGatewayBudgetError(snapshot.capUsd, snapshot.spentUsd);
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
