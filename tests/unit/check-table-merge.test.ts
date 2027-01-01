import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import "../helpers";
import { applyPendingMigrations, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { SCHEMA_SQL } from "@/lib/db/ddl";
import { syncTaskProgress } from "@/lib/task-progress";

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
});
