import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { user } from "@/lib/db/schema";
import { getDb } from "@/lib/db/client";
import {
  recordGatewayCallFailure,
  recordGatewayModelCall,
  recordGenerateTextUsage,
  recordUsage,
  summarizeUserUsage,
} from "@/lib/usage";
import { wrapGatewayStreamResult } from "@/lib/agent/gateway-provider";
import { runWithUsageContext } from "@/lib/usage-context";
import {
  assertSharedCreditAvailable,
  SharedCreditCapError,
} from "@/lib/shared-credit";
import { execFileSync } from "node:child_process";
import path from "node:path";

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

function finishChunk(input: {
  generationId: string;
  cost: number;
  inputTokens: number;
  outputTokens: number;
  model?: string;
}) {
  return {
    type: "finish",
    usage: {
      inputTokens: { total: input.inputTokens },
      outputTokens: { total: input.outputTokens },
    },
    providerMetadata: {
      gateway: {
        generationId: input.generationId,
        cost: input.cost,
        routing: { canonicalSlug: input.model ?? "openai/gpt-5" },
      },
    },
  };
}

describe("gateway usage recording", () => {
  beforeEach(async () => {
    await resetDbForTests();
    await insertUser("tester", "tester@example.com");
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  it("records nested doStream usage and stays idempotent on generation_id", async () => {
    await runWithUsageContext({ userId: "tester", role: "sandbox", taskId: null }, async () => {
      await recordGatewayModelCall(
        finishChunk({
          generationId: "gen_stream_1",
          cost: 0.12,
          inputTokens: 800,
          outputTokens: 40,
        }),
        "openai/gpt-5",
      );
      await recordGatewayModelCall(
        finishChunk({
          generationId: "gen_stream_1",
          cost: 0.12,
          inputTokens: 800,
          outputTokens: 40,
        }),
        "openai/gpt-5",
      );
    });

    const summary = await summarizeUserUsage("tester");
    expect(summary.allTime.calls).toBe(1);
    expect(summary.allTime.costUsd).toBeCloseTo(0.12, 10);
    expect(summary.allTime.inputTokens).toBe(800);
    expect(summary.allTime.outputTokens).toBe(40);
  });

  it("records every generateText step once by generation_id", async () => {
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      recordGenerateTextUsage(
        {
          usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40 },
          steps: [
            finishChunk({
              generationId: "gen_step_1",
              cost: 0.01,
              inputTokens: 10,
              outputTokens: 4,
            }),
            finishChunk({
              generationId: "gen_step_2",
              cost: 0.02,
              inputTokens: 20,
              outputTokens: 6,
            }),
          ],
        },
        { role: "main", model: "openai/gpt-5" },
      ),
    );

    const rows = await createScopedDb("tester").listUsageLogs();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.generationId).sort()).toEqual(["gen_step_1", "gen_step_2"]);
    expect(rows.reduce((sum, row) => sum + row.costUsd, 0)).toBeCloseTo(0.03, 10);
  });

  it("records a billed failure that includes a generation id", async () => {
    const error = Object.assign(new Error("gateway aborted"), {
      generationId: "gen_abort_1",
    });
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      recordGatewayCallFailure(error, "openai/gpt-5"),
    );
    const rows = await createScopedDb("tester").listUsageLogs();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.generationId).toBe("gen_abort_1");
  });

  it("records stream finish, abort, and failed chunks from the model wrapper", async () => {
    const finish = finishChunk({
      generationId: "gen_wrap_finish",
      cost: 0.05,
      inputTokens: 12,
      outputTokens: 3,
    });
    const attribution = { userId: "tester", role: "sandbox" as const, taskId: null };
    const finishedAttributed = wrapGatewayStreamResult(
      {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "response-metadata", id: "gen_wrap_finish" });
            controller.enqueue(finish);
            controller.close();
          },
        }),
      },
      "openai/gpt-5",
      attribution,
    ) as { stream: ReadableStream<unknown> };

    const reader = finishedAttributed.stream.getReader();
    while (!(await reader.read()).done) {
      // drain outside usage ALS, matching streamed consumption
    }

    const abortedAttributed = wrapGatewayStreamResult(
      {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "response-metadata", id: "gen_wrap_abort" });
          },
          cancel() {},
        }),
      },
      "openai/gpt-5",
      { userId: "tester", role: "main", taskId: null },
    ) as { stream: ReadableStream<unknown> };
    const abortReader = abortedAttributed.stream.getReader();
    await abortReader.read();
    await abortReader.cancel("timeout");

    const rows = await createScopedDb("tester").listUsageLogs();
    expect(rows.map((row) => row.generationId).sort()).toEqual([
      "gen_wrap_abort",
      "gen_wrap_finish",
    ]);
    expect(rows.find((row) => row.generationId === "gen_wrap_finish")?.costUsd).toBeCloseTo(
      0.05,
      10,
    );
  });

  it("fills a zero-cost abort row when the same generation later reports cost", async () => {
    await recordUsage({
      userId: "tester",
      role: "main",
      model: "openai/gpt-5",
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      generationId: "gen_upgrade",
    });
    await runWithUsageContext({ userId: "tester", role: "main" }, () =>
      recordGatewayModelCall(
        finishChunk({
          generationId: "gen_upgrade",
          cost: 0.07,
          inputTokens: 50,
          outputTokens: 9,
        }),
        "openai/gpt-5",
      ),
    );
    const summary = await summarizeUserUsage("tester");
    expect(summary.allTime.calls).toBe(1);
    expect(summary.allTime.costUsd).toBeCloseTo(0.07, 10);
    expect(summary.allTime.inputTokens).toBe(50);
  });

  it("blocks the next shared-credit call after recorded spend reaches the cap", async () => {
    process.env.BUSYBOY_SHARED_CREDIT_CAP_USD = "0.05";
    await insertUser("guest", "guest@example.com");
    await recordUsage({
      userId: "guest",
      role: "sandbox",
      model: "openai/gpt-5",
      inputTokens: 10,
      outputTokens: 10,
      costUsd: 0.05,
      generationId: "gen_cap_1",
      creditSource: "shared",
    });
    await expect(assertSharedCreditAvailable("guest")).rejects.toBeInstanceOf(
      SharedCreditCapError,
    );
    delete process.env.BUSYBOY_SHARED_CREDIT_CAP_USD;
  });

  it("fails the structural guard when a model call skips recording", () => {
    const script = path.resolve(__dirname, "../../scripts/check-gateway-usage.mjs");
    expect(() => execFileSync(process.execPath, [script], { encoding: "utf8" })).not.toThrow();
  });

  it("keeps web search, recovery, and retros on the recording path", async () => {
    const fs = await import("node:fs");
    const web = fs.readFileSync(path.resolve(__dirname, "../../src/lib/agent/web-tools.ts"), "utf8");
    const recovery = fs.readFileSync(path.resolve(__dirname, "../../src/lib/task-recovery.ts"), "utf8");
    const retros = fs.readFileSync(path.resolve(__dirname, "../../src/lib/retros.ts"), "utf8");
    expect(web).toContain("recordGenerateTextUsage");
    expect(recovery).toContain("recordGenerateTextUsage");
    expect(recovery).toContain("runWithUsageContext");
    expect(retros).toContain("runWithUsageContext");
  });
});
