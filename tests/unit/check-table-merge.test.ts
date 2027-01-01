import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import "../helpers";
import { applyPendingMigrations, getDb, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { taskChecks, taskSteps } from "@/lib/db/schema";
import { SCHEMA_SQL } from "@/lib/db/ddl";
import { syncTaskProgress } from "@/lib/task-progress";
import { eq } from "drizzle-orm";

describe("task check table merge", () => {
  afterEach(async () => {
    await resetDbForTests();
  });

  it("copies task_progress_checks into task_checks and survives a second init", async () => {
    const pglite = new PGlite();
    await pglite.exec(SCHEMA_SQL);
    await pglite.exec(`
      CREATE TABLE IF NOT EXISTS task_progress_checks (
        id text PRIMARY KEY,
        user_id text NOT NULL,
        task_id text NOT NULL,
        sort_order integer NOT NULL,
        criterion text NOT NULL,
        status text NOT NULL,
        checker text NOT NULL,
        checked_at timestamptz,
        how_checked text,
        evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await pglite.query(
      `INSERT INTO task_progress_checks
        (id, user_id, task_id, sort_order, criterion, status, checker, how_checked, evidence_refs)
       VALUES ($1, $2, $3, 0, $4, 'pass', 'auto', $5, $6::jsonb)`,
      [
        "check-progress-1",
        "user-1",
        "task-1",
        "It should run the app locally.",
        "Opened the homepage.",
        JSON.stringify(["homepage log"]),
      ],
    );
    await resetDbForTests(pglite);
    await applyPendingMigrations();
    await applyPendingMigrations();

    const copied = await pglite.query<{
      id: string;
      text: string;
      status: string;
      kind: string;
      sort_order: number;
    }>(
      `SELECT id, text, status, kind, sort_order FROM task_checks WHERE id = $1`,
      ["check-progress-1"],
    );
    expect(copied.rows).toEqual([
      {
        id: "check-progress-1",
        text: "It should run the app locally.",
        status: "passed",
        kind: "auto",
        sort_order: 0,
      },
    ]);
    const leftover = await pglite.query(
      `SELECT 1 AS present FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_name = 'task_progress_checks'`,
    );
    expect(leftover.rows).toEqual([]);
  });

  it("boots when leftover progress checks collide with existing task_checks sort orders", async () => {
    const pglite = new PGlite();
    await pglite.exec(SCHEMA_SQL);
    await pglite.exec(`
      ALTER TABLE task_checks ADD COLUMN IF NOT EXISTS sort_order integer;
      CREATE UNIQUE INDEX IF NOT EXISTS task_checks_task_order_idx
        ON task_checks(task_id, sort_order) WHERE sort_order IS NOT NULL;
      CREATE TABLE IF NOT EXISTS task_progress_checks (
        id text PRIMARY KEY,
        user_id text NOT NULL,
        task_id text NOT NULL,
        sort_order integer NOT NULL,
        criterion text NOT NULL,
        status text NOT NULL,
        checker text NOT NULL,
        checked_at timestamptz,
        how_checked text,
        evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await pglite.query(
      `INSERT INTO task_checks
        (id, user_id, task_id, text, kind, status, evidence, sort_order)
       VALUES ($1, $2, $3, $4, 'auto', 'pending', '[]'::jsonb, 0)`,
      ["check-existing-1", "user-1", "task-1", "Existing criterion"],
    );
    await pglite.query(
      `INSERT INTO task_progress_checks
        (id, user_id, task_id, sort_order, criterion, status, checker)
       VALUES ($1, $2, $3, 0, $4, 'pass', 'auto')`,
      ["check-progress-collide", "user-1", "task-1", "Progress criterion"],
    );
    await resetDbForTests(pglite);
    await applyPendingMigrations();
    await applyPendingMigrations();

    const kept = await pglite.query<{ id: string; text: string }>(
      `SELECT id, text FROM task_checks WHERE task_id = $1 ORDER BY id`,
      ["task-1"],
    );
    expect(kept.rows).toEqual([{ id: "check-existing-1", text: "Existing criterion" }]);
    const leftover = await pglite.query(
      `SELECT 1 AS present FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_name = 'task_progress_checks'`,
    );
    expect(leftover.rows).toEqual([]);
  });

  it("lets evidence read the same check id the task detail lists", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Draft a note",
      endState: "It should run the app locally.",
      steps: ["draft"],
      status: "in_progress",
    });
    const progress = await syncTaskProgress("tester", task.id);
    const listed = progress?.checks[0];
    expect(listed?.id).toBeTruthy();
    const stored = await db.getTaskCheck(listed!.id);
    expect(stored?.id).toBe(listed?.id);
    expect(stored?.text).toBe(listed?.criterion);
    expect(stored?.status).toBe("pending");
  });

  it("syncs the same task twice at once without a duplicate step", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Draft a note",
      endState: "It should run the app locally.",
      steps: ["draft", "check"],
      status: "in_progress",
    });
    const sql = await getDb();
    await sql.delete(taskSteps).where(eq(taskSteps.taskId, task.id));
    await sql.delete(taskChecks).where(eq(taskChecks.taskId, task.id));
    await Promise.all([
      syncTaskProgress("tester", task.id),
      syncTaskProgress("tester", task.id),
    ]);
    const steps = await db.listTaskSteps(task.id);
    const checks = await db.listTaskProgressChecks(task.id);
    expect(steps).toHaveLength(2);
    expect(checks).toHaveLength(1);
  });
});
