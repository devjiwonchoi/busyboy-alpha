import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { tasks, usageLogs, type UsageRole } from "./db/schema";
import { newId } from "./ids";
import { getUsageContext, noteUnattributedUsage } from "./usage-context";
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
  creditSource?: "user" | "owner" | "shared";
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

function tokenCount(value: unknown): number {
  if (value && typeof value === "object" && "total" in value) {
    return asNonNegativeInt((value as { total?: unknown }).total);
  }
  return asNonNegativeInt(value);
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
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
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
  if (generationId) {
    const existing = await db
      .select({
        id: usageLogs.id,
        costUsd: usageLogs.costUsd,
        inputTokens: usageLogs.inputTokens,
        outputTokens: usageLogs.outputTokens,
        totalTokens: usageLogs.totalTokens,
        taskId: usageLogs.taskId,
      })
      .from(usageLogs)
      .where(eq(usageLogs.generationId, generationId))
      .limit(1);
    const prior = existing[0];
    if (prior) {
      if (!prior.taskId) noteUnattributedUsage(prior.id);
      const priorCost = asCost(prior.costUsd);
      const priorTokens = asNonNegativeInt(prior.totalTokens);
      if (priorCost > 0 || costUsd <= 0) {
        if (priorTokens > 0 || totalTokens <= 0) return;
      }
      const nextCost = Math.max(priorCost, costUsd);
      const nextInput = Math.max(asNonNegativeInt(prior.inputTokens), inputTokens);
      const nextOutput = Math.max(asNonNegativeInt(prior.outputTokens), outputTokens);
      const nextTotal = nextInput + nextOutput;
      await db
        .update(usageLogs)
        .set({
          costUsd: nextCost,
          inputTokens: nextInput,
          outputTokens: nextOutput,
          totalTokens: nextTotal,
          model,
          requestedModel,
          autoTier,
          routing,
        })
        .where(eq(usageLogs.id, prior.id));
      const billedTaskId = taskId ?? prior.taskId;
      if (!billedTaskId) return;
      const deltaTokens = Math.max(0, nextTotal - priorTokens);
      const deltaCost = Math.max(0, nextCost - priorCost);
      if (deltaTokens === 0 && deltaCost === 0) return;
      await db
        .update(tasks)
        .set({
          tokensUsed: sql`${tasks.tokensUsed} + ${deltaTokens}`,
          costUsd: sql`${tasks.costUsd} + ${deltaCost}`,
          updatedAt: new Date(),
        })
        .where(and(eq(tasks.userId, userId), eq(tasks.id, billedTaskId)));
      const { noteOwnerGatewaySpendRecorded } = await import("./owner-gateway-budget");
      await noteOwnerGatewaySpendRecorded();
      return;
    }
  }

  const usageId = newId();
  try {
    await db.insert(usageLogs).values({
      id: usageId,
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
  } catch (error) {
    if (generationId && isUniqueViolation(error)) return;
    throw error;
  }
  const { noteOwnerGatewaySpendRecorded } = await import("./owner-gateway-budget");
  await noteOwnerGatewaySpendRecorded();

  if (!taskId) {
    noteUnattributedUsage(usageId);
    return;
  }

  await db
    .update(tasks)
    .set({
      tokensUsed: sql`${tasks.tokensUsed} + ${totalTokens}`,
      costUsd: sql`${tasks.costUsd} + ${costUsd}`,
      updatedAt: new Date(),
    })
    .where(and(eq(tasks.userId, userId), eq(tasks.id, taskId)));
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String(error);
  return code === "23505" || /unique|duplicate/i.test(message);
}

async function resolveUsageUserId(): Promise<string | null> {
  const fromContext = getUsageContext()?.userId?.trim();
  if (fromContext) return fromContext;
  const { getCapturedUserGatewayUserId } = await import("./ai-gateway-key");
  return getCapturedUserGatewayUserId()?.trim() || null;
}

export async function captureGatewayUsageAttribution(): Promise<{
  userId: string;
  taskId: string | null;
  role: UsageRole;
} | null> {
  const context = getUsageContext();
  const userId = (await resolveUsageUserId()) ?? "";
  if (!userId) return null;
  return {
    userId,
    taskId: context?.taskId ?? null,
    role: context?.role ?? "main",
  };
}

async function lookupGatewayGeneration(generationId: string): Promise<{
  costUsd: number | null;
  inputTokens: number;
  outputTokens: number;
  model: string | null;
} | null> {
  try {
    const { assertSharedCreditForCurrentCall } = await import("./shared-credit");
    await assertSharedCreditForCurrentCall();
    const { getGatewayProvider } = await import("./agent/gateway-provider");
    const provider = getGatewayProvider() as {
      getGenerationInfo?: (params: { id: string }) => Promise<{
        totalCost?: number;
        gatewayCost?: number;
        usage?: number;
        promptTokens?: number;
        completionTokens?: number;
        model?: string;
      }>;
    };
    if (typeof provider.getGenerationInfo !== "function") return null;
    const info = await provider.getGenerationInfo({ id: generationId });
    const cost =
      asFiniteNumber(info.gatewayCost) ??
      asFiniteNumber(info.totalCost) ??
      asFiniteNumber(info.usage);
    return {
      costUsd: cost != null && cost >= 0 ? cost : null,
      inputTokens: asNonNegativeInt(info.promptTokens),
      outputTokens: asNonNegativeInt(info.completionTokens),
      model: asTrimmedString(info.model),
    };
  } catch {
    return null;
  }
}

function readGenerationIdFromUnknown(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const direct =
    asTrimmedString(record.generationId) ||
    asTrimmedString(record.generation_id);
  if (direct) return direct;
  const nested = record.cause;
  if (nested && nested !== value) return readGenerationIdFromUnknown(nested);
  const data = record.data;
  if (data && typeof data === "object") {
    const fromData = readGenerationIdFromUnknown(data);
    if (fromData) return fromData;
  }
  return extractGatewayCallMeta(value, "unknown").generationId;
}

export async function recordGatewayModelCall(
  result: unknown,
  requestedModel: string,
  options?: {
    role?: UsageRole;
    taskId?: string | null;
    userId?: string | null;
  },
): Promise<void> {
  try {
    const userId = options?.userId?.trim() || (await resolveUsageUserId());
    if (!userId) return;
    const context = getUsageContext();
    const tokens = readUsageTokens(result);
    const meta = extractGatewayCallMeta(result, requestedModel);
    let costUsd = meta.costUsd;
    let inputTokens = tokens.inputTokens;
    let outputTokens = tokens.outputTokens;
    let servedModel = meta.servedModel;
    if ((costUsd == null || (inputTokens === 0 && outputTokens === 0)) && meta.generationId) {
      const info = await lookupGatewayGeneration(meta.generationId);
      if (info) {
        if (costUsd == null && info.costUsd != null) costUsd = info.costUsd;
        if (inputTokens === 0) inputTokens = info.inputTokens;
        if (outputTokens === 0) outputTokens = info.outputTokens;
        if (info.model) servedModel = info.model;
      }
    }
    if (costUsd == null) {
      costUsd = await extractGatewayCostUsd(
        result,
        servedModel,
        inputTokens,
        outputTokens,
      );
    }
    await recordUsage({
      userId,
      taskId: options?.taskId === undefined ? (context?.taskId ?? null) : options.taskId,
      role: options?.role ?? context?.role ?? "main",
      model: servedModel,
      requestedModel: meta.requestedModel,
      generationId: meta.generationId,
      autoTier: meta.autoTier,
      routing: meta.routing,
      inputTokens,
      outputTokens,
      costUsd,
    });
  } catch (error) {
    console.error("[busyboy] Failed to record gateway model call", error);
  }
}

export async function recordGatewayGenerationId(
  generationId: string,
  requestedModel: string,
  options?: {
    role?: UsageRole;
    taskId?: string | null;
    userId?: string | null;
  },
): Promise<void> {
  const id = generationId.trim();
  if (!id) return;
  await recordGatewayModelCall(
    {
      providerMetadata: {
        gateway: { generationId: id },
      },
    },
    requestedModel,
    options,
  );
}

export async function recordGatewayCallFailure(
  error: unknown,
  requestedModel: string,
  options?: {
    role?: UsageRole;
    taskId?: string | null;
    userId?: string | null;
  },
): Promise<void> {
  try {
    const generationId = readGenerationIdFromUnknown(error);
    if (generationId) {
      await recordGatewayGenerationId(generationId, requestedModel, options);
      return;
    }
    if (error && typeof error === "object") {
      const record = error as Record<string, unknown>;
      if (record.usage || record.providerMetadata) {
        await recordGatewayModelCall(error, requestedModel, options);
      }
    }
  } catch (recordError) {
    console.error("[busyboy] Failed to record billed gateway failure", recordError);
  }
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
    const userId = (await resolveUsageUserId()) ?? context?.userId?.trim();
    if (!userId) return;

    const steps =
      result && typeof result === "object" && Array.isArray((result as { steps?: unknown }).steps)
        ? ((result as { steps: unknown[] }).steps ?? [])
        : [];
    const stepHasGeneration = steps.some(
      (step) => extractGatewayCallMeta(step, options.model).generationId,
    );
    if (steps.length > 0 && stepHasGeneration) {
      for (const step of steps) {
        await recordGatewayModelCall(step, options.model, {
          role: options.role,
          taskId: options.taskId,
        });
      }
      return;
    }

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
    autoTiers: AUTO_TIERS.map((tier) => ({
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
