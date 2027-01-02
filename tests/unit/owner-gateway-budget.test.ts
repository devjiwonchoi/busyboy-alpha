import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { POST as spendAlertTest } from "@/app/api/cron/spend-alert-test/route";
import {
  runWithUserGatewayKey,
  saveUserAiGatewayApiKey,
} from "@/lib/ai-gateway-key";
import { resolveGatewayAuth } from "@/lib/agent/gateway-provider";
import { wrapModelWithSharedCreditCap } from "@/lib/agent/gateway-provider";
import {
  resolveDifficultyRoutedModel,
  saveUserDifficultyModels,
  setDifficultyDecisionInvokerForTests,
  setDifficultyRaterForTests,
} from "@/lib/difficulty-models";
import { defaultModelForCurrentAuth } from "@/lib/agent/default-model";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { ownerGatewayBudget, user } from "@/lib/db/schema";
import {
  activeOwnerGatewayReservedUsd,
  assertOwnerGatewayBudgetForCurrentCall,
  deliverOwnerGatewaySpendAlerts,
  OwnerGatewayBudgetError,
  refreshOwnerGatewaySpend,
  releaseOwnerGatewayReservation,
  reserveOwnerGatewayBudgetForCurrentCall,
  setOwnerGatewayRefreshPauseForTests,
  signSpendAlert,
} from "@/lib/owner-gateway-budget";
import {
  prepareOwnerGatewayFunding,
  resetOwnerGatewayFundingForTests,
} from "@/lib/owner-gateway-funding";
import { getSharedCreditStatus } from "@/lib/shared-credit";
import { recordUsage } from "@/lib/usage";
import { runWithUsageContext } from "@/lib/usage-context";
import { eq } from "drizzle-orm";

const OWNER_KEY = "vck_owner_budget_key_zzzz";
const GUEST_KEY = "vck_guest_personal_key_yyyy";

async function insertUser(id: string, email: string) {
  const db = await getDb();
  await db
    .insert(user)
    .values({
      id,
      name: id,
      email,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoNothing();
}

describe("owner gateway budget", () => {
  beforeEach(async () => {
    await resetDbForTests();
    resetOwnerGatewayFundingForTests();
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.BUSYBOY_OWNER_EMAIL;
    delete process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_ALERT_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_MIN_RESERVE_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
    delete process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_URL;
    delete process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_SECRET;
    await insertUser("tester", "tester@example.com");
    await insertUser("guest", "guest@example.com");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setDifficultyDecisionInvokerForTests(undefined);
    setDifficultyRaterForTests(undefined);
    setOwnerGatewayRefreshPauseForTests(undefined);
    delete process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_ALERT_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_MIN_RESERVE_USD;
    delete process.env.BUSYBOY_OWNER_GATEWAY_MAX_OUTPUT_TOKENS;
    delete process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_URL;
    delete process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_SECRET;
  });

  it("funds a keyless user with the owner key and keeps vercel/auto", async () => {
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await prepareOwnerGatewayFunding();

    const resolved = await runWithUserGatewayKey("guest", async () => {
      expect(defaultModelForCurrentAuth()).toBe("vercel/auto");
      return resolveGatewayAuth("oidc-token");
    });
    expect(resolved).toEqual({ source: "owner", apiKey: OWNER_KEY });
  });

  it("keeps a user's own key and leaves OIDC in place when the owner has no key", async () => {
    await saveUserAiGatewayApiKey("guest", GUEST_KEY);
    await prepareOwnerGatewayFunding();
    const own = await runWithUserGatewayKey("guest", async () => resolveGatewayAuth());
    expect(own).toEqual({ source: "user", apiKey: GUEST_KEY });

    await saveUserAiGatewayApiKey("guest", null);
    resetOwnerGatewayFundingForTests();
    await prepareOwnerGatewayFunding();
    process.env.VERCEL_OIDC_TOKEN = "oidc-token-value";
    const shared = await runWithUserGatewayKey("guest", async () =>
      resolveGatewayAuth("oidc-token-value"),
    );
    expect(shared.source).toBe("oidc");
  });

  it("does not fall back to OIDC after the owner budget is exhausted", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "1";
    process.env.VERCEL_OIDC_TOKEN = "oidc-token-value";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 1,
      creditSource: "owner",
    });

    await runWithUsageContext({ userId: "guest", role: "main" }, async () => {
      await runWithUserGatewayKey("guest", async () => {
        await expect(assertOwnerGatewayBudgetForCurrentCall()).rejects.toBeInstanceOf(
          OwnerGatewayBudgetError,
        );
        expect(resolveGatewayAuth("oidc-token-value")).toEqual({
          source: "owner",
          apiKey: OWNER_KEY,
        });
      });
    });
  });

  it("does not invoke the difficulty decision provider after the aggregate cap", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "1";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 1,
      creditSource: "owner",
    });
    setDifficultyRaterForTests(undefined);
    await saveUserDifficultyModels("guest", {
      light: null,
      standard: null,
      advanced: "anthropic/claude-sonnet-5.6",
      frontier: null,
    });
    let decisionCalls = 0;
    setDifficultyDecisionInvokerForTests(async () => {
      decisionCalls += 1;
      throw new Error("decision provider should not be called");
    });

    await expect(
      runWithUsageContext({ userId: "guest", role: "main" }, () =>
        runWithUserGatewayKey("guest", () =>
          resolveDifficultyRoutedModel({
            requestedModel: "vercel/auto",
            prompt: "Review this architecture.",
          }),
        ),
      ),
    ).rejects.toBeInstanceOf(OwnerGatewayBudgetError);
    expect(decisionCalls).toBe(0);
    setDifficultyDecisionInvokerForTests(undefined);
  });

  it("stops the next mid-run step once aggregate spend reaches the cap", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "0.05";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    let calls = 0;
    const model = wrapModelWithSharedCreditCap(
      {
        specificationVersion: "v4",
        provider: "gateway",
        modelId: "vercel/auto",
        async doStream() {
          calls += 1;
          await recordUsage({
            userId: "guest",
            role: "sandbox",
            model: "openai/gpt-5",
            inputTokens: 10,
            outputTokens: 4,
            costUsd: 0.05,
            creditSource: "owner",
            generationId: `gen_mid_${calls}`,
          });
          return { stream: null };
        },
      },
      "vercel/auto",
    );

    await runWithUsageContext({ userId: "guest", role: "sandbox" }, async () => {
      await runWithUserGatewayKey("guest", async () => {
        await model.doStream();
        await expect(model.doStream()).rejects.toBeInstanceOf(OwnerGatewayBudgetError);
      });
    });
    expect(calls).toBe(1);
  });

  it("still applies the $5 shared cap to keyless non-owner spend on the owner key", async () => {
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 5,
      creditSource: "owner",
    });
    const status = await getSharedCreditStatus("guest");
    expect(status.applies).toBe(true);
    expect(status.blocked).toBe(true);
  });

  it("ignores a team-wide gateway total_used jump when enforcing BusyBoy spend", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "2";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 0.4,
      creditSource: "owner",
    });

    const db = await getDb();
    await db.execute(
      (await import("drizzle-orm")).sql`
        UPDATE owner_gateway_budget
        SET baseline_total_used = 6561218.75,
            gateway_total_used = 6561218.75,
            gateway_delta_usd = 0
        WHERE id = 'owner'
      `,
    );

    let creditsReads = 0;
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v1/credits")) {
          creditsReads += 1;
          return Response.json({
            balance: "1.00",
            total_used: "6562218.75",
          });
        }
        return Response.json({});
      },
    );

    await db.execute(
      (await import("drizzle-orm")).sql`
        UPDATE owner_gateway_budget
        SET gateway_total_used = 6562218.75,
            gateway_delta_usd = 1000,
            spent_usd = 1000,
            alert_usd_sent_at = now(),
            alert_cap_sent_at = now()
        WHERE id = 'owner'
      `,
    );

    const snapshot = await refreshOwnerGatewaySpend();
    expect(creditsReads).toBe(0);
    expect(snapshot.recordedUsd).toBeCloseTo(0.4, 8);
    expect(snapshot.spentUsd).toBeCloseTo(0.4, 8);

    const [row] = await db
      .select()
      .from(ownerGatewayBudget)
      .where(eq(ownerGatewayBudget.id, "owner"));
    expect(row?.spentUsd).toBeCloseTo(0.4, 8);
    expect(row?.recordedUsd).toBeCloseTo(0.4, 8);
    expect(row?.alertUsdSentAt).toBeNull();
    expect(row?.alertCapSentAt).toBeNull();

    const reservationId = await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.2)),
    );
    expect(reservationId).toBeTruthy();
    await releaseOwnerGatewayReservation(reservationId);
    await expect(assertOwnerGatewayBudgetForCurrentCall()).resolves.toBeUndefined();
  });

  it("sends each spend alert once and retries a failed webhook later", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_ALERT_USD = "1";
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "2";
    process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_URL = "https://alerts.example/spend";
    process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_SECRET = "spend-alert-secret";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);

    const bodies: string[] = [];
    let failNext = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(String(init?.body ?? ""));
        if (failNext) {
          failNext = false;
          return new Response("nope", { status: 500 });
        }
        return new Response("ok", { status: 200 });
      }),
    );
    await recordUsage({
      userId: "tester",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 1,
      creditSource: "user",
    });

    await deliverOwnerGatewaySpendAlerts();
    await deliverOwnerGatewaySpendAlerts();
    await deliverOwnerGatewaySpendAlerts();
    expect(bodies).toHaveLength(2);
    expect(JSON.parse(bodies[1] ?? "{}")).toMatchObject({
      event: "spend_threshold",
      spent_usd: 1,
      threshold_usd: 1,
      cap_usd: 2,
      test: false,
    });

    const db = await getDb();
    const rows = await db
      .select()
      .from(ownerGatewayBudget)
      .where(eq(ownerGatewayBudget.id, "owner"));
    expect(rows[0]?.alertUsdSentAt).toBeTruthy();
    expect(rows[0]?.alertCapSentAt).toBeNull();
  });

  it("exposes aggregate spend in SQL and sends a signed test alert", async () => {
    process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_URL = "https://alerts.example/spend";
    process.env.BUSYBOY_SPEND_ALERT_WEBHOOK_SECRET = "spend-alert-secret";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 8,
      outputTokens: 2,
      costUsd: 3.25,
      creditSource: "owner",
    });
    await refreshOwnerGatewaySpend();

    const db = await getDb();
    const sqlRows = await db
      .select({
        spentUsd: ownerGatewayBudget.spentUsd,
        recordedUsd: ownerGatewayBudget.recordedUsd,
      })
      .from(ownerGatewayBudget)
      .where(eq(ownerGatewayBudget.id, "owner"));
    expect(sqlRows[0]?.spentUsd).toBeCloseTo(3.25, 8);
    expect(sqlRows[0]?.recordedUsd).toBeCloseTo(3.25, 8);

    let signed = "";
    let raw = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        raw = String(init?.body ?? "");
        signed = new Headers(init?.headers).get("X-BusyBoy-Signature") ?? "";
        return new Response("ok", { status: 200 });
      }),
    );

    const unauthorized = await spendAlertTest(
      new Request("http://localhost/api/cron/spend-alert-test", { method: "POST" }),
    );
    expect(unauthorized.status).toBe(401);

    const response = await spendAlertTest(
      new Request("http://localhost/api/cron/spend-alert-test", {
        method: "POST",
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    expect(JSON.parse(raw)).toMatchObject({
      event: "spend_test",
      test: true,
      spent_usd: 3.25,
    });
    const match = /^t=(\d+),v1=([0-9a-f]+)$/.exec(signed);
    expect(match).toBeTruthy();
    const expected = createHmac("sha256", "spend-alert-secret")
      .update(`${match?.[1]}.${raw}`)
      .digest("hex");
    expect(match?.[2]).toBe(expected);
    expect(signSpendAlert(raw, "spend-alert-secret", Number(match?.[1]))).toBe(signed);

    const budget = await db
      .select()
      .from(ownerGatewayBudget)
      .where(eq(ownerGatewayBudget.id, "owner"));
    expect(budget[0]?.alertUsdSentAt).toBeNull();
  });

  it("keeps concurrent reservations from exceeding the aggregate cap", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "1";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 0.2,
      creditSource: "owner",
    });

    const attempts = await Promise.allSettled(
      [0, 1, 2].map(() =>
        runWithUsageContext({ userId: "guest", role: "main" }, () =>
          runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.6)),
        ),
      ),
    );
    const reserved = attempts.flatMap((attempt) =>
      attempt.status === "fulfilled" && attempt.value ? [attempt.value] : [],
    );
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");
    expect(reserved).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    expect(rejected.every((attempt) => attempt.reason instanceof OwnerGatewayBudgetError)).toBe(
      true,
    );
    expect(await activeOwnerGatewayReservedUsd()).toBeCloseTo(0.6, 8);
    expect(0.2 + (await activeOwnerGatewayReservedUsd())).toBeLessThanOrEqual(1);

    await releaseOwnerGatewayReservation(reserved[0]);
    expect(await activeOwnerGatewayReservedUsd()).toBe(0);
  });

  it("drops a stale reservation so a crashed call does not hold the cap", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "1";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    const db = await getDb();
    await db.execute(
      (await import("drizzle-orm")).sql`
        INSERT INTO owner_gateway_reservations (
          id, user_id, reserved_usd, applies_user_cap, expires_at
        ) VALUES (
          'stale-hold', 'guest', 0.6, true, now() - interval '1 minute'
        )
      `,
    );
    await db.execute(
      (await import("drizzle-orm")).sql`
        UPDATE owner_gateway_budget SET reserved_usd = 0.6 WHERE id = 'owner'
      `,
    );
    await db.execute(
      (await import("drizzle-orm")).sql`
        INSERT INTO owner_gateway_user_budget (user_id, spent_usd, reserved_usd)
        VALUES ('guest', 0, 0.6)
      `,
    );

    const reservationId = await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.6)),
    );
    expect(reservationId).toBeTruthy();
    expect(await activeOwnerGatewayReservedUsd()).toBeCloseTo(0.6, 8);
    await releaseOwnerGatewayReservation(reservationId);
  });

  it("bounds keyless output tokens and leaves the owner's own limit alone", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "300";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    const seen: Array<number | undefined> = [];
    const model = wrapModelWithSharedCreditCap(
      {
        specificationVersion: "v4",
        provider: "gateway",
        modelId: "vercel/auto",
        async doGenerate(options: { prompt?: string; maxOutputTokens?: number }) {
          seen.push(options.maxOutputTokens);
          return { content: [], finishReason: "stop", usage: {}, warnings: [] };
        },
      },
      "vercel/auto",
    );

    await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () => model.doGenerate({ prompt: "hello" })),
    );
    await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () =>
        model.doGenerate({ prompt: "hello", maxOutputTokens: 64_000 }),
      ),
    );
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      runWithUserGatewayKey("tester", () => model.doGenerate({ prompt: "write the patch" })),
    );
    expect(seen[0]).toBe(32_000);
    expect(seen[1]).toBe(64_000);
    expect(seen[2]).toBeUndefined();
    expect(await activeOwnerGatewayReservedUsd()).toBe(0);
  });

  it("lets a keyless user near the $5 cap continue with a smaller hold", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "300";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 4.1,
      creditSource: "owner",
    });
    let seenMax: number | undefined;
    const model = wrapModelWithSharedCreditCap(
      {
        specificationVersion: "v4",
        provider: "gateway",
        modelId: "vercel/auto",
        async doGenerate(options: { prompt?: string; maxOutputTokens?: number }) {
          seenMax = options.maxOutputTokens;
          return { content: [], finishReason: "stop", usage: {}, warnings: [] };
        },
      },
      "vercel/auto",
    );

    await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () => model.doGenerate({ prompt: "short" })),
    );
    expect(seenMax).toBeGreaterThan(0);
    expect(seenMax).toBeLessThanOrEqual(32_000);
    expect((await getSharedCreditStatus("guest")).spentUsd).toBeCloseTo(4.1, 8);
  });

  it("keeps displayed shared-credit spend settled while a reservation is held", async () => {
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 1.25,
      creditSource: "owner",
    });
    const reservationId = await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.4)),
    );
    expect(reservationId).toBeTruthy();
    expect(await activeOwnerGatewayReservedUsd("guest")).toBeCloseTo(0.4, 8);
    expect((await getSharedCreditStatus("guest")).spentUsd).toBeCloseTo(1.25, 8);
    await releaseOwnerGatewayReservation(reservationId);
  });

  it("clamps a keyless output ceiling to the remaining budget", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "300";
    process.env.BUSYBOY_SHARED_CREDIT_CAP_USD = "5";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 4.9,
      creditSource: "owner",
    });
    let seenMax = 0;
    const model = wrapModelWithSharedCreditCap(
      {
        specificationVersion: "v4",
        provider: "gateway",
        modelId: "vercel/auto",
        async doGenerate(options: { prompt?: string; maxOutputTokens?: number }) {
          seenMax = options.maxOutputTokens ?? 0;
          return { content: [], finishReason: "stop", usage: {}, warnings: [] };
        },
      },
      "vercel/auto",
    );

    await runWithUsageContext({ userId: "guest", role: "main" }, () =>
      runWithUserGatewayKey("guest", () =>
        model.doGenerate({ prompt: "short", maxOutputTokens: 32_000 }),
      ),
    );
    expect(seenMax).toBeGreaterThan(0);
    expect(seenMax).toBeLessThan(32_000);
    delete process.env.BUSYBOY_SHARED_CREDIT_CAP_USD;
  });

  it("keeps settled spend when an older refresh resumes after a newer settlement", async () => {
    process.env.BUSYBOY_OWNER_GATEWAY_CAP_USD = "2";
    await saveUserAiGatewayApiKey("tester", OWNER_KEY);
    await refreshOwnerGatewaySpend();

    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let refreshPaused = false;
    setOwnerGatewayRefreshPauseForTests(async () => {
      refreshPaused = true;
      await refreshGate;
    });

    const staleRefresh = refreshOwnerGatewaySpend();
    while (!refreshPaused) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    setOwnerGatewayRefreshPauseForTests(undefined);

    await recordUsage({
      userId: "guest",
      role: "main",
      model: "vercel/auto",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 2.1,
      creditSource: "owner",
    });
    await expect(
      runWithUsageContext({ userId: "guest", role: "main" }, () =>
        runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.01)),
      ),
    ).rejects.toBeInstanceOf(OwnerGatewayBudgetError);

    releaseRefresh();
    await staleRefresh;

    const db = await getDb();
    const [row] = await db
      .select({ spentUsd: ownerGatewayBudget.spentUsd, recordedUsd: ownerGatewayBudget.recordedUsd })
      .from(ownerGatewayBudget)
      .where(eq(ownerGatewayBudget.id, "owner"));
    expect(row?.spentUsd).toBeGreaterThanOrEqual(2.1);
    expect(row?.recordedUsd).toBeGreaterThanOrEqual(2.1);

    await expect(
      runWithUsageContext({ userId: "guest", role: "main" }, () =>
        runWithUserGatewayKey("guest", () => reserveOwnerGatewayBudgetForCurrentCall(0.01)),
      ),
    ).rejects.toBeInstanceOf(OwnerGatewayBudgetError);
  });
});
