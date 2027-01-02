import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { tasks, usageLogs, type UsageRole } from "./db/schema";
import { newId } from "./ids";
import { getUsageContext } from "./usage-context";
import { formatUsd } from "./usage-format";

export { formatUsd };

const MODELS_URL = "https://ai-gateway.vercel.sh/v1/models";
const PRICING_TTL_MS = 60 * 60 * 1000;
const PRICING_TIMEOUT_MS = 2500;

export type ModelPricing = {
  input: number;
  output: number;
};

export type UsageWindow = {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  calls: number;
};

export type UsageLogLike = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  createdAt: Date | string;
  requestedModel?: string | null;
  generationId?: string | null;
  autoTier?: string | null;
  routing?: unknown;
};

export type RecordUsageInput = {
  userId: string;
  taskId?: string | null;
  role: UsageRole;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  creditSource?: "user" | "shared";
  requestedModel?: string | null;
  generationId?: string | null;
  autoTier?: string | null;
  routing?: unknown;
};

export const AUTO_TIERS = ["light", "standard", "advanced", "frontier"] as const;
export type AutoTier = (typeof AUTO_TIERS)[number];

export type GatewayCallMeta = {
  servedModel: string;
  requestedModel: string;
  generationId: string | null;
  autoTier: AutoTier | null;
  routing: unknown;
  costUsd: number | null;
};

type PricingCache = {
  fetchedAt: number;
  byModel: Map<string, ModelPricing>;
};

const pricingState = globalThis as unknown as {
  busyboyGatewayPricing?: PricingCache;
  busyboyGatewayPricingInflight?: Promise<Map<string, ModelPricing>>;
};

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asNonNegativeInt(value: unknown): number {
  const parsed = asFiniteNumber(value);
  if (parsed == null) return 0;
  return Math.max(0, Math.round(parsed));
}

function asCost(value: unknown): number {
  const parsed = asFiniteNumber(value);
  if (parsed == null || parsed < 0) return 0;
  return parsed;
}

function readGatewayRecord(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== "object") return null;
  const metadata = (result as { providerMetadata?: unknown }).providerMetadata;
  if (!metadata || typeof metadata !== "object") return null;
  const gateway = (metadata as { gateway?: unknown }).gateway;
  if (!gateway || typeof gateway !== "object") return null;
  return gateway as Record<string, unknown>;
}

function lastStep(result: unknown): unknown {
  if (!result || typeof result !== "object") return null;
  const steps = (result as { steps?: unknown }).steps;
  if (!Array.isArray(steps) || steps.length === 0) return null;
  return steps[steps.length - 1] ?? null;
}

function readGatewayCost(result: unknown): number | null {
  const record = readGatewayRecord(result);
  if (!record) return null;
  for (const value of [record.cost, record.generationCost, record.totalCost, record.gatewayCost]) {
    const parsed = asFiniteNumber(value);
    if (parsed != null && parsed >= 0) return parsed;
  }
  return null;
}

function asTrimmedString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeAutoTier(value: unknown): AutoTier | null {
  const raw = asTrimmedString(value)?.toLowerCase();
  if (!raw) return null;
  return (AUTO_TIERS as readonly string[]).includes(raw) ? (raw as AutoTier) : null;
}

function readTierFromProbabilities(value: unknown): AutoTier | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  let best: AutoTier | null = null;
  let bestScore = -1;
  for (const tier of AUTO_TIERS) {
    const score =
      asFiniteNumber(record[tier]) ??
      asFiniteNumber(record[tier[0]!.toUpperCase() + tier.slice(1)]);
    if (score == null) continue;
    if (score > bestScore) {
      best = tier;
      bestScore = score;
    }
  }
  return best;
}

export function readAutoTier(routing: unknown): AutoTier | null {
  if (!routing || typeof routing !== "object") return null;
  const record = routing as Record<string, unknown>;
  const decision =
    record.decision && typeof record.decision === "object"
      ? (record.decision as Record<string, unknown>)
      : null;
  return (
    normalizeAutoTier(record.tier) ||
    normalizeAutoTier(record.difficulty) ||
    normalizeAutoTier(decision?.tier) ||
    normalizeAutoTier(decision?.difficulty) ||
    readTierFromProbabilities(record.tierProbabilities) ||
    readTierFromProbabilities(record.probabilities) ||
    readTierFromProbabilities(decision?.tierProbabilities) ||
    readTierFromProbabilities(decision?.probabilities) ||
    readTierFromProbabilities(decision?.tiers)
  );
}

export function extractGatewayCallMeta(
  result: unknown,
  requestedModel: string,
): GatewayCallMeta {
  const requested = requestedModel.trim() || "unknown";
  const gateway = readGatewayRecord(result) ?? readGatewayRecord(lastStep(result));
  const routingValue = gateway?.routing;
  const routerValue = gateway?.router;
  const routing =
    routingValue && typeof routingValue === "object"
      ? (routingValue as Record<string, unknown>)
      : null;
  const servedModel =
    asTrimmedString(routing?.canonicalSlug) ||
    asTrimmedString(gateway?.canonicalSlug) ||
    requested;
  const generationId =
    asTrimmedString(gateway?.generationId) ||
    asTrimmedString(routing?.generationId);
  const autoTier = readAutoTier(routerValue) || readAutoTier(routing);
  const storedRouting =
    routerValue && typeof routerValue === "object"
      ? routerValue
      : routingValue && typeof routingValue === "object"
        ? routingValue
        : null;
  return {
    servedModel,
    requestedModel: requested,
    generationId,
    autoTier,
    routing: storedRouting,
    costUsd: readGatewayCost(result) ?? readGatewayCost(lastStep(result)),
  };
}

function readUsageTokens(result: unknown): {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
} {
  const record = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  const usage =
    (record.usage && typeof record.usage === "object"
      ? (record.usage as Record<string, unknown>)
      : null) ??
    (record.totalUsage && typeof record.totalUsage === "object"
      ? (record.totalUsage as Record<string, unknown>)
      : null);
  const inputTokens = asNonNegativeInt(usage?.inputTokens);
  const outputTokens = asNonNegativeInt(usage?.outputTokens);
  const totalTokens =
    asNonNegativeInt(usage?.totalTokens) || inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}

function parsePricingMap(payload: unknown): Map<string, ModelPricing> {
  const byModel = new Map<string, ModelPricing>();
  const rows =
    payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: unknown[] }).data ?? [])
      : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id = (row as { id?: unknown }).id;
    const pricing = (row as { pricing?: unknown }).pricing;
    if (typeof id !== "string" || !pricing || typeof pricing !== "object") continue;
    const input = asFiniteNumber((pricing as { input?: unknown }).input);
    const output = asFiniteNumber((pricing as { output?: unknown }).output);
    if (input == null || output == null || input < 0 || output < 0) continue;
    byModel.set(id, { input, output });
  }
  return byModel;
}

async function fetchPricingMap(): Promise<Map<string, ModelPricing>> {
  const cached = pricingState.busyboyGatewayPricing;
  if (cached && Date.now() - cached.fetchedAt < PRICING_TTL_MS) {
    return cached.byModel;
  }
  if (pricingState.busyboyGatewayPricingInflight) {
    return pricingState.busyboyGatewayPricingInflight;
  }

  pricingState.busyboyGatewayPricingInflight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PRICING_TIMEOUT_MS);
    try {
      const response = await fetch(MODELS_URL, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return cached?.byModel ?? new Map();
      const payload = (await response.json()) as unknown;
      const byModel = parsePricingMap(payload);
      pricingState.busyboyGatewayPricing = { fetchedAt: Date.now(), byModel };
      return byModel;
    } catch {
      return cached?.byModel ?? new Map();
    } finally {
      clearTimeout(timer);
      pricingState.busyboyGatewayPricingInflight = undefined;
    }
  })();

  return pricingState.busyboyGatewayPricingInflight;
}

export function resetGatewayPricingCacheForTests(): void {
  pricingState.busyboyGatewayPricing = undefined;
  pricingState.busyboyGatewayPricingInflight = undefined;
}

export async function extractGatewayCostUsd(
  result: unknown,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): Promise<number> {
  try {
    const gatewayCost = readGatewayCost(result);
    if (gatewayCost != null) return gatewayCost;

    const pricing = (await fetchPricingMap()).get(modelId);
    if (!pricing) return 0;
    const input = asNonNegativeInt(inputTokens);
    const output = asNonNegativeInt(outputTokens);
    const cost = input * pricing.input + output * pricing.output;
    return Number.isFinite(cost) && cost > 0 ? cost : 0;
  } catch {
    return 0;
  }
}

async function extractResultCostUsd(
  result: unknown,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): Promise<number> {
  const steps =
    result && typeof result === "object" && Array.isArray((result as { steps?: unknown }).steps)
      ? ((result as { steps: unknown[] }).steps ?? [])
      : [];
  if (steps.length > 1) {
    let total = 0;
    let sawCost = false;
    for (const step of steps) {
      const tokens = readUsageTokens(step);
      const stepCost = await extractGatewayCostUsd(
        step,
        modelId,
        tokens.inputTokens,
        tokens.outputTokens,
      );
      if (stepCost > 0) sawCost = true;
      total += stepCost;
    }
    if (sawCost) return total;
  }
  return extractGatewayCostUsd(result, modelId, inputTokens, outputTokens);
}

export async function recordUsage(input: RecordUsageInput): Promise<void> {
  const userId = input.userId.trim();
  if (!userId) return;

  const inputTokens = asNonNegativeInt(input.inputTokens);
  const outputTokens = asNonNegativeInt(input.outputTokens);
  const totalTokens = inputTokens + outputTokens;
  const costUsd = asCost(input.costUsd);
  const taskId = input.taskId?.trim() ? input.taskId.trim() : null;
  const model = input.model.trim() || "unknown";
  const requestedModel = input.requestedModel?.trim() || null;
  const generationId = input.generationId?.trim() || null;
  const autoTier = normalizeAutoTier(input.autoTier);
  const routing =
    input.routing && typeof input.routing === "object" ? input.routing : null;
  const { currentCreditSource } = await import("./shared-credit");
  const creditSource = input.creditSource ?? currentCreditSource();

  const db = await getDb();
  await db.insert(usageLogs).values({
    id: newId(),
    userId,
    taskId,
    role: input.role,
    model,
    inputTokens,
    outputTokens,
    totalTokens,
    costUsd,
    creditSource,
    requestedModel,
    generationId,
    autoTier,
    routing,
    createdAt: new Date(),
  });

  if (!taskId) return;

  await db
    .update(tasks)
    .set({
      tokensUsed: sql`${tasks.tokensUsed} + ${totalTokens}`,
      costUsd: sql`${tasks.costUsd} + ${costUsd}`,
      updatedAt: new Date(),
    })
    .where(and(eq(tasks.userId, userId), eq(tasks.id, taskId)));
}

export async function recordGenerateTextUsage(
  result: unknown,
  options: {
    role?: UsageRole;
    model: string;
    taskId?: string | null;
  },
): Promise<void> {
  try {
    const context = getUsageContext();
    const userId = context?.userId?.trim();
    if (!userId) return;

    const tokens = readUsageTokens(result);
    const meta = extractGatewayCallMeta(result, options.model);
    const costUsd = await extractResultCostUsd(
      result,
      meta.servedModel,
      tokens.inputTokens,
      tokens.outputTokens,
    );
    await recordUsage({
      userId,
      taskId: options.taskId === undefined ? (context?.taskId ?? null) : options.taskId,
      role: options.role ?? context?.role ?? "main",
      model: meta.servedModel,
      requestedModel: meta.requestedModel,
      generationId: meta.generationId,
      autoTier: meta.autoTier,
      routing: meta.routing,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      costUsd,
    });
  } catch (error) {
    console.error("[busyboy] Failed to record AI usage", error);
  }
}

export async function recordMockUsage(input: {
  role?: UsageRole;
  model?: string;
  taskId?: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}): Promise<void> {
  if (process.env.BUSYBOY_TEST_AUTH !== "1") return;
  try {
    const context = getUsageContext();
    const userId = context?.userId?.trim();
    if (!userId) return;
    await recordUsage({
      userId,
      taskId: input.taskId === undefined ? (context?.taskId ?? null) : input.taskId,
      role: input.role ?? context?.role ?? "main",
      model: input.model ?? "mock/busyboy",
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      costUsd: input.costUsd,
    });
  } catch (error) {
    console.error("[busyboy] Failed to record mock usage", error);
  }
}

function emptyWindow(): UsageWindow {
  return {
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    calls: 0,
  };
}

function addToWindow(window: UsageWindow, row: UsageLogLike): void {
  window.costUsd += asCost(row.costUsd);
  window.inputTokens += asNonNegativeInt(row.inputTokens);
  window.outputTokens += asNonNegativeInt(row.outputTokens);
  window.totalTokens += asNonNegativeInt(row.totalTokens);
  window.calls += 1;
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function aggregateUsageLogs(
  rows: UsageLogLike[],
  now = new Date(),
): {
  today: UsageWindow;
  last7Days: UsageWindow;
  last30Days: UsageWindow;
  allTime: UsageWindow;
  byModel: Array<{ model: string; costUsd: number; totalTokens: number; calls: number }>;
  autoTiers: Array<{ tier: AutoTier; calls: number }>;
} {
  const todayStart = startOfUtcDay(now).getTime();
  const last7Start = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const last30Start = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const today = emptyWindow();
  const last7Days = emptyWindow();
  const last30Days = emptyWindow();
  const allTime = emptyWindow();
  const models = new Map<string, { model: string; costUsd: number; totalTokens: number; calls: number }>();
  const tiers = new Map<AutoTier, number>();

  for (const row of rows) {
    const created = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    const ts = created.getTime();
    addToWindow(allTime, row);
    if (Number.isFinite(ts) && ts >= last30Start) addToWindow(last30Days, row);
    if (Number.isFinite(ts) && ts >= last7Start) addToWindow(last7Days, row);
    if (Number.isFinite(ts) && ts >= todayStart) addToWindow(today, row);

    if (!Number.isFinite(ts) || ts < last30Start) continue;

    const current = models.get(row.model) ?? {
      model: row.model,
      costUsd: 0,
      totalTokens: 0,
      calls: 0,
    };
    current.costUsd += asCost(row.costUsd);
    current.totalTokens += asNonNegativeInt(row.totalTokens);
    current.calls += 1;
    models.set(row.model, current);

    const tier = normalizeAutoTier(row.autoTier);
    if (tier) tiers.set(tier, (tiers.get(tier) ?? 0) + 1);
  }

  return {
    today,
    last7Days,
    last30Days,
    allTime,
    byModel: [...models.values()].sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens),
    autoTiers: AUTO_TIERS.filter((tier) => (tiers.get(tier) ?? 0) > 0).map((tier) => ({
      tier,
      calls: tiers.get(tier) ?? 0,
    })),
  };
}

export async function summarizeUserUsage(userId: string) {
  const db = await getDb();
  const rows = await db
    .select()
    .from(usageLogs)
    .where(eq(usageLogs.userId, userId));
  const aggregated = aggregateUsageLogs(
    rows.map((row) => ({
      model: row.model,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      totalTokens: row.totalTokens,
      costUsd: asCost(row.costUsd),
      createdAt: row.createdAt,
      requestedModel: row.requestedModel,
      generationId: row.generationId,
      autoTier: row.autoTier,
      routing: row.routing,
    })),
  );

  const taskRows = await db
    .select({
      id: tasks.id,
      refNumber: tasks.refNumber,
      intention: tasks.intention,
      tokensUsed: tasks.tokensUsed,
      costUsd: tasks.costUsd,
      updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    .where(eq(tasks.userId, userId));

  const recentTasks = [...taskRows]
    .sort((a, b) => {
      const aTime = a.updatedAt instanceof Date ? a.updatedAt.getTime() : 0;
      const bTime = b.updatedAt instanceof Date ? b.updatedAt.getTime() : 0;
      return bTime - aTime;
    })
    .slice(0, 8)
    .map((task) => ({
      id: task.id,
      refNumber: task.refNumber,
      intention: task.intention,
      tokensUsed: task.tokensUsed,
      costUsd: asCost(task.costUsd),
    }));

  return { ...aggregated, recentTasks };
}
