import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../tests/helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import {
  aggregateUsageLogs,
  extractGatewayCallMeta,
  extractGatewayCostUsd,
  formatUsd,
  recordGenerateTextUsage,
  recordUsage,
  resetGatewayPricingCacheForTests,
  summarizeUserUsage,
} from "@/lib/usage";
import {
  formatTaskUsage,
  formatTokenCount,
  formatUsageTableTokens,
} from "@/lib/usage-format";
import { runWithUsageContext } from "@/lib/usage-context";
import { recordMockUsage } from "@/lib/usage";

describe("formatUsd", () => {
  it("renders zero as $0.00", () => {
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("keeps small gateway costs readable", () => {
    expect(formatUsd(0.0042)).toBe("$0.0042");
    expect(formatUsd(1.2)).toBe("$1.20");
    expect(formatUsd(0.0000912)).toBe("$0.000091");
  });
});

describe("formatTokenCount", () => {
  it("compacts thousands", () => {
    expect(formatTokenCount(3200)).toBe("3.2k");
    expect(formatUsageTableTokens(30)).toBe("30");
    expect(formatUsageTableTokens(412000)).toBe("412K");
    expect(formatTaskUsage(0, 0)).toBe("$0.00");
    expect(formatTaskUsage(0.0042, 3200)).toBe("$0.0042 · 3.2k tokens");
  });
});

describe("extractGatewayCallMeta", () => {
  it("reads the served model, generation id, cost, and auto tier", () => {
    expect(
      extractGatewayCallMeta(
        {
          providerMetadata: {
            gateway: {
              cost: 0.002,
              generationId: "gen_123",
              routing: {
                originalModelId: "vercel/auto",
                canonicalSlug: "openai/gpt-6.2-sol",
                finalProvider: "openai",
              },
              router: {
                slug: "auto",
                decision: {
                  outcome: "rated",
                  probabilities: { light: 0.1, standard: 0.2, advanced: 0.6, frontier: 0.1 },
                },
              },
            },
          },
        },
        "vercel/auto",
      ),
    ).toMatchObject({
      servedModel: "openai/gpt-6.2-sol",
      requestedModel: "vercel/auto",
      generationId: "gen_123",
      autoTier: "advanced",
      costUsd: 0.002,
    });
  });

  it("falls back to the requested model when routing metadata is absent", () => {
    expect(extractGatewayCallMeta({}, "openai/gpt-4.1-mini")).toMatchObject({
      servedModel: "openai/gpt-4.1-mini",
      requestedModel: "openai/gpt-4.1-mini",
      generationId: null,
      autoTier: null,
    });
  });
});

describe("extractGatewayCostUsd", () => {
  beforeEach(() => {
    resetGatewayPricingCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGatewayPricingCacheForTests();
  });

  it("reads numeric gateway metadata cost", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      extractGatewayCostUsd(
        { providerMetadata: { gateway: { cost: 0.0042 } } },
        "openai/gpt-4.1-mini",
        100,
        20,
      ),
    ).resolves.toBe(0.0042);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads gateway generation cost when cost is absent", async () => {
    await expect(
      extractGatewayCostUsd(
        { providerMetadata: { gateway: { generationCost: 0.0025 } } },
        "openai/gpt-4.1-mini",
        10,
        10,
      ),
    ).resolves.toBe(0.0025);
  });

  it("reads string gateway metadata cost", async () => {
    await expect(
      extractGatewayCostUsd(
        { providerMetadata: { gateway: { cost: "0.0015" } } },
        "openai/gpt-4.1-mini",
        10,
        10,
      ),
    ).resolves.toBe(0.0015);
  });

  it("falls back to cached model pricing when gateway cost is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "openai/gpt-4.1-mini",
              pricing: { input: "0.0000004", output: "0.0000016" },
            },
          ],
        }),
      })),
    );

    await expect(
      extractGatewayCostUsd({}, "openai/gpt-4.1-mini", 1000, 500),
    ).resolves.toBeCloseTo(0.0012, 10);
  });

  it("returns 0 for malformed gateway values and unavailable pricing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    await expect(
      extractGatewayCostUsd(
        { providerMetadata: { gateway: { cost: "not-a-number" } } },
        "openai/gpt-4.1-mini",
        100,
        20,
      ),
    ).resolves.toBe(0);
    await expect(
      extractGatewayCostUsd(
        { providerMetadata: { gateway: { cost: Number.NaN } } },
        "missing/model",
        100,
        20,
      ),
    ).resolves.toBe(0);
  });
});

describe("aggregateUsageLogs", () => {
  it("windows today, 7 days, 30 days, and all time and sorts models by cost", () => {
    const now = new Date("2026-12-27T18:00:00.000Z");
    const summary = aggregateUsageLogs(
      [
        {
          model: "openai/gpt-4.1-mini",
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          costUsd: 0.01,
          createdAt: "2026-12-27T10:00:00.000Z",
        },
        {
          model: "anthropic/claude-sonnet-4.5",
          inputTokens: 20,
          outputTokens: 10,
          totalTokens: 30,
          costUsd: 0.05,
          createdAt: "2026-12-22T10:00:00.000Z",
        },
        {
          model: "openai/gpt-4.1-mini",
          inputTokens: 4,
          outputTokens: 1,
          totalTokens: 5,
          costUsd: 0.002,
          createdAt: "2026-11-01T10:00:00.000Z",
        },
      ],
      now,
    );

    expect(summary.today).toMatchObject({ calls: 1, totalTokens: 15, costUsd: 0.01 });
    expect(summary.last7Days.calls).toBe(2);
    expect(summary.last30Days.calls).toBe(2);
    expect(summary.allTime.calls).toBe(3);
    expect(summary.byModel.map((row) => row.model)).toEqual([
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-4.1-mini",
    ]);
    expect(summary.byModel.find((row) => row.model === "openai/gpt-4.1-mini")).toMatchObject({
      calls: 1,
      totalTokens: 15,
      costUsd: 0.01,
    });
    expect(summary.autoTiers).toEqual([
      { tier: "light", calls: 0 },
      { tier: "standard", calls: 0 },
      { tier: "advanced", calls: 0 },
      { tier: "frontier", calls: 0 },
    ]);
  });

  it("counts requests, tokens, cost, and auto tiers for the last 30 days", () => {
    const now = new Date("2026-12-27T18:00:00.000Z");
    const summary = aggregateUsageLogs(
      [
        {
          model: "anthropic/claude-sonnet-5",
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          costUsd: 0.02,
          createdAt: "2026-12-27T10:00:00.000Z",
          autoTier: "advanced",
        },
        {
          model: "anthropic/claude-sonnet-5",
          inputTokens: 8,
          outputTokens: 2,
          totalTokens: 10,
          costUsd: 0.01,
          createdAt: "2026-12-20T10:00:00.000Z",
          autoTier: "advanced",
        },
        {
          model: "openai/gpt-4.1-mini",
          inputTokens: 4,
          outputTokens: 1,
          totalTokens: 5,
          costUsd: 0.001,
          createdAt: "2026-12-26T10:00:00.000Z",
          autoTier: "light",
        },
        {
          model: "openai/gpt-4.1-mini",
          inputTokens: 40,
          outputTokens: 10,
          totalTokens: 50,
          costUsd: 0.2,
          createdAt: "2026-11-01T10:00:00.000Z",
          autoTier: "frontier",
        },
      ],
      now,
    );

    expect(summary.byModel).toEqual([
      {
        model: "anthropic/claude-sonnet-5",
        calls: 2,
        totalTokens: 25,
        costUsd: 0.03,
      },
      {
        model: "openai/gpt-4.1-mini",
        calls: 1,
        totalTokens: 5,
        costUsd: 0.001,
      },
    ]);
    expect(summary.autoTiers).toEqual([
      { tier: "light", calls: 1 },
      { tier: "standard", calls: 0 },
      { tier: "advanced", calls: 2 },
      { tier: "frontier", calls: 0 },
    ]);
  });
});

describe("recordUsage", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("inserts a log and increments the owning task totals", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "track spend",
      endState: "It should track spend",
      steps: ["record"],
      status: "needs_you",
    });

    await recordUsage({
      userId: "tester",
      taskId: task.id,
      role: "worker",
      model: "mock/busyboy",
      inputTokens: 28,
      outputTokens: 12,
      costUsd: 0.0000304,
    });

    const updated = await db.getTask(task.id);
    expect(updated?.tokensUsed).toBe(40);
    expect(updated?.costUsd).toBeCloseTo(0.0000304, 10);

    const summary = await summarizeUserUsage("tester");
    expect(summary.allTime.calls).toBe(1);
    expect(summary.recentTasks[0]?.id).toBe(task.id);
    expect(summary.byModel[0]?.model).toBe("mock/busyboy");
  });

  it("records the served model, generation id, cost, and auto tier from gateway metadata", async () => {
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      recordGenerateTextUsage(
        {
          usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 },
          providerMetadata: {
            gateway: {
              cost: "0.0031",
              generationId: "gen_auto_1",
              routing: {
                originalModelId: "vercel/auto",
                canonicalSlug: "anthropic/claude-sonnet-5",
                finalProvider: "anthropic",
              },
              router: {
                slug: "auto",
                decision: {
                  outcome: "rated",
                  model: "vercel/decision",
                  tier: "advanced",
                },
              },
            },
          },
        },
        { role: "main", model: "vercel/auto" },
      ),
    );

    const summary = await summarizeUserUsage("tester");
    expect(summary.allTime.calls).toBe(1);
    expect(summary.allTime.costUsd).toBeCloseTo(0.0031, 10);
    expect(summary.byModel[0]?.model).toBe("anthropic/claude-sonnet-5");

    const db = createScopedDb("tester");
    const rows = await db.listUsageLogs();
    expect(rows[0]?.model).toBe("anthropic/claude-sonnet-5");
    expect(rows[0]?.requestedModel).toBe("vercel/auto");
    expect(rows[0]?.generationId).toBe("gen_auto_1");
    expect(rows[0]?.autoTier).toBe("advanced");
  });

  it("does not increment another user's task", async () => {
    const bob = createScopedDb("bob");
    const task = await bob.insertTask({
      intention: "bob goal",
      endState: "It should stay isolated",
      steps: ["noop"],
      status: "needs_you",
    });

    await recordUsage({
      userId: "alice",
      taskId: task.id,
      role: "main",
      model: "mock/busyboy",
      inputTokens: 8,
      outputTokens: 2,
      costUsd: 0.01,
    });

    expect((await bob.getTask(task.id))?.tokensUsed).toBe(0);
    expect((await summarizeUserUsage("alice")).allTime.calls).toBe(1);
    expect((await summarizeUserUsage("bob")).allTime.calls).toBe(0);
  });

  it("records synthetic mock usage when test auth is enabled", async () => {
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      recordMockUsage({
        inputTokens: 80,
        outputTokens: 32,
        costUsd: 0.0000832,
      }),
    );
    const summary = await summarizeUserUsage("tester");
    expect(summary.today.calls).toBe(1);
    expect(summary.today.totalTokens).toBe(112);
  });
});
