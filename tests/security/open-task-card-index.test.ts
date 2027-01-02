import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { bootstrapPglite } from "@/lib/db/client";
import {
  OPEN_TASK_CARD_CLEANUP_SQL,
  OPEN_TASK_CARD_INDEX_SQL,
} from "@/lib/db/ddl";

describe("open task card uniqueness", () => {
  it("cleans duplicate open cards and keeps one open card per task", async () => {
    const db = new PGlite();
    await bootstrapPglite(db);
    await db.exec(`DROP INDEX IF EXISTS messages_one_open_task_card_idx`);
    await db.query(
      `INSERT INTO messages (id, user_id, seq, role, kind, content, task_id, payload)
       VALUES
         ('card-old', 'user-1', 1, 'assistant', 'confirmation', 'Older ask', 'task-1', '{"status":"needs_you"}'::jsonb),
         ('card-new', 'user-1', 2, 'assistant', 'confirmation', 'Newer ask', 'task-1', '{"status":"needs_you"}'::jsonb),
         ('card-other', 'user-1', 3, 'assistant', 'confirmation', 'Other task', 'task-2', '{"status":"needs_you"}'::jsonb)`,
    );
    await db.exec(OPEN_TASK_CARD_CLEANUP_SQL);
    await db.exec(OPEN_TASK_CARD_INDEX_SQL);

    const open = await db.query<{ id: string; task_id: string }>(
      `SELECT id, task_id
       FROM messages
       WHERE kind = 'confirmation'
         AND COALESCE(payload->>'superseded', 'false') <> 'true'
       ORDER BY seq`,
    );
    expect(open.rows.map((row) => row.id)).toEqual(["card-new", "card-other"]);

    await expect(
      db.query(
        `INSERT INTO messages (id, user_id, seq, role, kind, content, task_id, payload)
         VALUES ('card-dup', 'user-1', 4, 'assistant', 'confirmation', 'Duplicate', 'task-1', '{"status":"needs_you"}'::jsonb)`,
      ),
    ).rejects.toThrow(/messages_one_open_task_card_idx|duplicate key/i);

    await bootstrapPglite(db);
    await db.close();
  });
});
