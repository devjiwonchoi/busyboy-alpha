import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import {
  classifyTaskCostOutcome,
  COST_INSPECTION_QUERIES,
  taskCostSucceeded,
} from "@/lib/cost-measurement";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { recordUsage } from "@/lib/usage";

type QueryClient = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

async function queryRows(sqlText: string, params: unknown[] = []) {
  const db = await getDb();
  const client = (db as unknown as { $client: QueryClient }).$client;
  const result = await client.query(sqlText, params);
  return result.rows;
}

describe("task cost outcome", () => {
  it("treats a merged pull request as success and a closed pull request as failure", () => {
    expect(
      classifyTaskCostOutcome({
        status: "done",
        prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/1",
        prState: "merged",
      }),
    ).toBe("merged");
    expect(
      classifyTaskCostOutcome({
        status: "canceled",
        prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/1",
        prState: "closed",
      }),
    ).toBe("failed");
    expect(taskCostSucceeded("merged")).toBe(true);
    expect(taskCostSucceeded("completed")).toBe(true);
    expect(taskCostSucceeded("failed")).toBe(false);
  });

  it("treats a finished task without a pull request as completed", () => {
    expect(classifyTaskCostOutcome({ status: "done" })).toBe("completed");
    expect(classifyTaskCostOutcome({ status: "failed" })).toBe("failed");
    expect(classifyTaskCostOutcome({ status: "canceled" })).toBe("cancelled");
    expect(classifyTaskCostOutcome({ status: "needs_you" })).toBe("waiting");
    expect(classifyTaskCostOutcome({ status: "in_progress" })).toBe("open");
    expect(
      classifyTaskCostOutcome({
        status: "in_progress",
        deletedAt: new Date(),
      }),
    ).toBe("cancelled");
  });
});

describe("cost measurement views", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("keeps spend on soft-deleted tasks and separates unattributed usage", async () => {
    const db = createScopedDb("tester");
    const merged = await db.insertTask({
      intention: "Ship the merged change",
      endState: "The pull request is merged",
      steps: ["Open a pull request"],
      status: "done",
    });
    await db.updateTask(merged.id, {
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/10",
      prState: "merged",
      costUsd: 1.5,
    });
    const failed = await db.insertTask({
      intention: "Close without merging",
      endState: "The pull request merged",
      steps: ["Open a pull request"],
      status: "canceled",
    });
    await db.updateTask(failed.id, {
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/11",
      prState: "closed",
    });
    const deleted = await db.insertTask({
      intention: "Abandoned work",
      endState: "The work shipped",
      steps: ["Do the work"],
      status: "in_progress",
    });
    await db.updateTask(deleted.id, { deletedAt: new Date() });
    const waiting = await db.insertTask({
      intention: "Wait for approval",
      endState: "The user approved",
      steps: ["Ask"],
      status: "needs_you",
    });

    await recordUsage({
      userId: "tester",
      taskId: merged.id,
      role: "sandbox",
      model: "openai/gpt-5",
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 1.5,
    });
    await recordUsage({
      userId: "tester",
      taskId: failed.id,
      role: "worker",
      model: "openai/gpt-5",
      inputTokens: 80,
      outputTokens: 10,
      costUsd: 0.8,
    });
    await recordUsage({
      userId: "tester",
      taskId: deleted.id,
      role: "worker",
      model: "anthropic/claude",
      inputTokens: 40,
      outputTokens: 5,
      costUsd: 0.4,
    });
    await recordUsage({
      userId: "tester",
      taskId: waiting.id,
      role: "main",
      model: "openai/gpt-5",
      inputTokens: 10,
      outputTokens: 2,
      costUsd: 0.1,
    });
    await recordUsage({
      userId: "tester",
      taskId: null,
      role: "main",
      model: "openai/gpt-5",
      inputTokens: 30,
      outputTokens: 6,
      costUsd: 0.3,
    });

    await db.insertTaskEvent({
      taskId: merged.id,
      type: "step_boundary",
      payload: { index: 0 },
    });

    const tasks = await queryRows(COST_INSPECTION_QUERIES.taskCost, ["tester"]);
    const byId = new Map(tasks.map((row) => [String(row.task_id), row]));
    expect(byId.get(merged.id)?.outcome).toBe("merged");
    expect(byId.get(failed.id)?.outcome).toBe("failed");
    expect(byId.get(deleted.id)?.outcome).toBe("cancelled");
    expect(byId.get(deleted.id)?.deleted_at).toBeTruthy();
    expect(Number(byId.get(deleted.id)?.cost_usd)).toBeCloseTo(0.4);
    expect(byId.get(waiting.id)?.outcome).toBe("waiting");
    expect(byId.get(merged.id)?.cached_input_tokens).toBeNull();
    expect(byId.get(merged.id)?.reasoning_tokens).toBeNull();

    const unattributed = await queryRows(COST_INSPECTION_QUERIES.unattributedSpend, [
      "tester",
    ]);
    expect(unattributed).toHaveLength(1);
    expect(Number(unattributed[0]?.cost_usd)).toBeCloseTo(0.3);

    const summary = (await queryRows(COST_INSPECTION_QUERIES.costSummary, ["tester"]))[0];
    expect(Number(summary?.completed_tasks)).toBe(1);
    expect(Number(summary?.unsuccessful_tasks)).toBe(2);
    expect(Number(summary?.task_spend_usd)).toBeCloseTo(2.8);
    expect(Number(summary?.wasted_spend_usd)).toBeCloseTo(1.2);
    expect(Number(summary?.unattributed_spend_usd)).toBeCloseTo(0.3);
    expect(Number(summary?.cost_per_completed_task_usd)).toBeCloseTo(2.8);
    expect(Number(summary?.completion_rate)).toBeCloseTo(1 / 3);

    const sessions = await queryRows(COST_INSPECTION_QUERIES.sessionCost, ["tester"]);
    expect(
      sessions.some(
        (row) =>
          row.task_id === merged.id &&
          row.session_kind === "role" &&
          row.session_key === "sandbox",
      ),
    ).toBe(true);
    expect(
      sessions.some(
        (row) =>
          row.task_id === merged.id &&
          row.session_kind === "step" &&
          row.session_key === "0",
      ),
    ).toBe(true);

    const byModel = await queryRows(COST_INSPECTION_QUERIES.costByModel, ["tester"]);
    expect(byModel.some((row) => row.model === "openai/gpt-5")).toBe(true);
    const byRole = await queryRows(COST_INSPECTION_QUERIES.costByRole, ["tester"]);
    expect(byRole.some((row) => row.role === "sandbox")).toBe(true);
  });

  it("keeps the views when the database initializes twice", async () => {
    const { bootstrapPglite } = await import("@/lib/db/client");
    const { COST_MEASUREMENT_VIEW_SQL, SCHEMA_INIT_LOCK_TIMEOUT_SQL } =
      await import("@/lib/db/ddl");
    expect(SCHEMA_INIT_LOCK_TIMEOUT_SQL).toMatch(/lock_timeout/);
    const { PGlite } = await import("@electric-sql/pglite");
    expect(COST_MEASUREMENT_VIEW_SQL.some((sql) => /DROP VIEW/i.test(sql))).toBe(
      false,
    );
    expect(
      COST_MEASUREMENT_VIEW_SQL.every((sql) =>
        /CREATE OR REPLACE VIEW/i.test(sql),
      ),
    ).toBe(true);
    const pglite = new PGlite();
    await bootstrapPglite(pglite);
    const first = await pglite.query<{ relname: string; oid: number }>(
      `SELECT relname, oid
       FROM pg_class
       WHERE relkind = 'v'
         AND relname LIKE 'busyboy_%'
       ORDER BY relname`,
    );
    await bootstrapPglite(pglite);
    await Promise.all([bootstrapPglite(pglite), bootstrapPglite(pglite)]);
    const views = await pglite.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.views
       WHERE table_schema = current_schema()
         AND table_name LIKE 'busyboy_%'
       ORDER BY table_name`,
    );
    expect(views.rows.map((row) => row.table_name)).toEqual([
      "busyboy_agent_run_events",
      "busyboy_agent_runs",
      "busyboy_cost_by_model",
      "busyboy_cost_by_role",
      "busyboy_cost_summary",
      "busyboy_session_cost",
      "busyboy_task_cost",
      "busyboy_unattributed_spend",
      "busyboy_usage_calls",
    ]);
    const second = await pglite.query<{ relname: string; oid: number }>(
      `SELECT relname, oid
       FROM pg_class
       WHERE relkind = 'v'
         AND relname LIKE 'busyboy_%'
       ORDER BY relname`,
    );
    expect(second.rows).toEqual(first.rows);
    await pglite.close();
  });
});
