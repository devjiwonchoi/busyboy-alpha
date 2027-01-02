import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import "../helpers";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { agentRuns } from "@/lib/db/schema";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { createRuntimeMainTools } from "@/lib/agent/main-tools";
import { cancelTask } from "@/lib/task-lifecycle";
import { recordMockUsage } from "@/lib/usage";
import { runWithUsageContext } from "@/lib/usage-context";
import { attributeCurrentTurnToTask } from "@/lib/task-cost-attribution";
import { startAgentRun } from "@/lib/work-log";
import { flushBackgroundWorkForTests } from "@/lib/schedule";

async function listRuns(userId: string) {
  const db = await getDb();
  return db.select().from(agentRuns).where(eq(agentRuns.userId, userId));
}

describe("task cost attribution", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("attributes create-via-chat spend and the creating run, then cancels without waiting for the retro", async () => {
    const db = createScopedDb("tester");
    await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Earlier untrusted note.",
      tainted: true,
    });
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a launch checklist",
    });
    await runMainRouter("tester", message.id);

    const task = (await db.listTasks())[0];
    expect(task?.id).toBeTruthy();
    expect(task?.status).toBe("needs_you");
    const attributed = (await db.listUsageLogs()).filter((row) => row.taskId === task!.id);
    const attributedCost = attributed.reduce((sum, row) => sum + Number(row.costUsd ?? 0), 0);
    expect(attributed.length).toBeGreaterThan(0);
    expect(attributedCost).toBeGreaterThan(0);
    expect(attributed.every((row) => row.role !== "retro")).toBe(true);

    const runs = (await listRuns("tester")).filter((row) => row.taskId === task!.id);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.some((row) => row.role === "main")).toBe(true);

    process.env.BUSYBOY_RETRO_WRITE_DELAY_MS = "400";
    try {
      const started = Date.now();
      await cancelTask("tester", task!.id);
      expect(Date.now() - started).toBeLessThan(400);
      expect(await db.getRetroByTaskId(task!.id)).toBeNull();
      await flushBackgroundWorkForTests();
    } finally {
      delete process.env.BUSYBOY_RETRO_WRITE_DELAY_MS;
    }

    const retro = await db.getRetroByTaskId(task!.id);
    expect(retro?.outcome).toBe("canceled");
    const costLabel = `$${attributedCost.toFixed(4)}`;
    expect(`${retro?.wentWell} ${retro?.rememberNext}`).toContain(costLabel);
    expect(`${retro?.rememberNext}`).not.toMatch(/\$0\.0000/);

    const retroCalls = (await db.listUsageLogs()).filter(
      (row) => row.taskId === task!.id && row.role === "retro",
    );
    expect(retroCalls.length).toBeGreaterThan(0);
  });

  it("leaves chat turns that create no task unattributed", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "What is today's date?",
    });
    await runMainRouter("tester", message.id);
    expect(await db.listTasks()).toHaveLength(0);
    const logs = await db.listUsageLogs();
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every((row) => row.taskId == null)).toBe(true);
    const runs = await listRuns("tester");
    expect(runs.every((row) => row.taskId == null)).toBe(true);
  });

  it("does not cross-attribute concurrent turns for the same user", async () => {
    const db = createScopedDb("tester");
    await Promise.all([
      runWithUsageContext({ userId: "tester", role: "main", taskId: null }, async () => {
        await recordMockUsage({
          role: "main",
          inputTokens: 10,
          outputTokens: 4,
          costUsd: 0.11,
        });
        await startAgentRun({ userId: "tester", role: "main" });
        const task = await db.insertTask({
          intention: "Write a packing list",
          endState: "The list is written",
          steps: ["draft"],
          status: "needs_you",
        });
        await attributeCurrentTurnToTask("tester", task.id);
      }),
      runWithUsageContext({ userId: "tester", role: "main", taskId: null }, async () => {
        await recordMockUsage({
          role: "main",
          inputTokens: 8,
          outputTokens: 3,
          costUsd: 0.07,
        });
        await startAgentRun({ userId: "tester", role: "main" });
      }),
    ]);

    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(1);
    const logs = await db.listUsageLogs();
    const attributed = logs.filter((row) => row.taskId === tasks[0]!.id);
    const unattributed = logs.filter((row) => row.taskId == null);
    expect(attributed).toHaveLength(1);
    expect(attributed[0]?.costUsd).toBeCloseTo(0.11);
    expect(unattributed).toHaveLength(1);
    expect(unattributed[0]?.costUsd).toBeCloseTo(0.07);

    const runs = await listRuns("tester");
    expect(runs.filter((row) => row.taskId === tasks[0]!.id)).toHaveLength(1);
    expect(runs.filter((row) => row.taskId == null)).toHaveLength(1);
  });

  it("attributes one turn that creates several tasks without double counting", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a packing list and a launch checklist",
    });
    await runWithUsageContext({ userId: "tester", role: "main", taskId: null }, async () => {
      await recordMockUsage({
        role: "main",
        inputTokens: 12,
        outputTokens: 4,
        costUsd: 0.05,
      });
      const tools = await createRuntimeMainTools({
        userId: "tester",
        messageId: message.id,
        typedRequest: message.content,
        recentMessages: [],
        attachments: [],
        sources: [],
        toolErrors: [],
        untrustedContent: false,
      });
      const startTask = tools.start_task as unknown as {
        execute: (
          input: { goal: string; allowAdditional?: boolean },
          options: { toolCallId: string; messages: never[] },
        ) => Promise<unknown>;
      };
      const toolOpts = { toolCallId: "start-1", messages: [] as never[] };
      await startTask.execute({ goal: "Write a packing list" }, toolOpts);
      await recordMockUsage({
        role: "main",
        inputTokens: 6,
        outputTokens: 2,
        costUsd: 0.02,
      });
      await startTask.execute(
        {
          goal: "Write a launch checklist",
          allowAdditional: true,
        },
        { toolCallId: "start-2", messages: [] },
      );
      await recordMockUsage({
        role: "main",
        inputTokens: 5,
        outputTokens: 2,
        costUsd: 0.03,
      });
    });

    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(2);
    const first = tasks.find((task) => /packing list/i.test(task.intention));
    const second = tasks.find((task) => /launch checklist/i.test(task.intention));
    expect(first?.id).toBeTruthy();
    expect(second?.id).toBeTruthy();

    const logs = await db.listUsageLogs();
    const firstLogs = logs.filter((row) => row.taskId === first!.id);
    const secondLogs = logs.filter((row) => row.taskId === second!.id);
    const unattributed = logs.filter((row) => row.taskId == null);
    expect(unattributed).toHaveLength(0);
    expect(firstLogs.some((row) => Number(row.costUsd) === 0.05)).toBe(true);
    expect(firstLogs.some((row) => Number(row.costUsd) === 0.02)).toBe(true);
    expect(secondLogs.some((row) => Number(row.costUsd) === 0.03)).toBe(true);
    expect(firstLogs.some((row) => Number(row.costUsd) === 0.03)).toBe(false);
    expect(secondLogs.some((row) => Number(row.costUsd) === 0.05)).toBe(false);
    const ids = logs.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
