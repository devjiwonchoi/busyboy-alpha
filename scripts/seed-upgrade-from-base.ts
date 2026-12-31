import { hashPassword } from "better-auth/crypto";
import { Pool } from "pg";

const email = (process.env.BUSYBOY_E2E_EMAIL ?? "tester@example.com").trim().toLowerCase();
const password = process.env.BUSYBOY_E2E_PASSWORD ?? "correct-horse-battery";

async function columnNames(pool: Pool, table: string): Promise<Set<string>> {
  const result = await pool.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = $1`,
    [table],
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function main() {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url) {
    throw new Error("DATABASE_URL is required to seed the upgrade database");
  }

  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5_000 });
  const userId = "e2e-upgrade-base-user";
  const now = new Date().toISOString();

  try {
    await pool.query(
      `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
       VALUES ($1, $2, $3, true, $4, $4)`,
      [userId, "Tester", email, now],
    );
    await pool.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1, $2, 'credential', $2, $3, $4, $4)`,
      ["e2e-upgrade-base-account", userId, await hashPassword(password), now],
    );

    const projectColumns = await columnNames(pool, "projects");
    if (projectColumns.has("kind")) {
      await pool.query(
        `INSERT INTO projects (id, user_id, name, created_at, kind)
         VALUES ($1, $2, $3, $4, 'workspace')`,
        ["e2e-upgrade-base-project", userId, "Inbox", now],
      );
    } else {
      await pool.query(
        `INSERT INTO projects (id, user_id, name, created_at)
         VALUES ($1, $2, $3, $4)`,
        ["e2e-upgrade-base-project", userId, "Inbox", now],
      );
    }

    const taskColumns = await columnNames(pool, "tasks");
    const taskFields = [
      "id",
      "user_id",
      "project_id",
      "intention",
      "end_state",
      "steps",
      "priority",
      "status",
      "created_at",
      "updated_at",
    ];
    const taskValues: unknown[] = [
      "e2e-upgrade-base-task",
      userId,
      "e2e-upgrade-base-project",
      "Keep the base task",
      "The upgraded app still lists this task",
      JSON.stringify(["preserve"]),
      "medium",
      "done",
      now,
      now,
    ];
    if (taskColumns.has("ref_number")) {
      taskFields.push("ref_number");
      taskValues.push(1);
    }
    const placeholders = taskFields.map((field, index) =>
      field === "steps" ? `$${index + 1}::jsonb` : `$${index + 1}`,
    );
    await pool.query(
      `INSERT INTO tasks (${taskFields.join(", ")}) VALUES (${placeholders.join(", ")})`,
      taskValues,
    );

    const messageColumns = await columnNames(pool, "messages");
    if (messageColumns.has("thread")) {
      await pool.query(
        `INSERT INTO messages (id, user_id, seq, role, kind, content, created_at, thread)
         VALUES ($1, $2, 1, 'user', 'user', $3, $4, 'main')`,
        ["e2e-upgrade-base-message", userId, "hello from the base database", now],
      );
    } else {
      await pool.query(
        `INSERT INTO messages (id, user_id, seq, role, kind, content, created_at)
         VALUES ($1, $2, 1, 'user', 'user', $3, $4)`,
        ["e2e-upgrade-base-message", userId, "hello from the base database", now],
      );
    }

    const memoryColumns = await columnNames(pool, "memories");
    if (memoryColumns.has("kind") && memoryColumns.has("writer")) {
      await pool.query(
        `INSERT INTO memories (id, user_id, scope, content, created_at, kind, writer)
         VALUES ($1, $2, 'global', $3, $4, 'note', 'main')`,
        ["e2e-upgrade-base-memory", userId, "remember the base upgrade", now],
      );
    } else {
      await pool.query(
        `INSERT INTO memories (id, user_id, scope, content, created_at)
         VALUES ($1, $2, 'global', $3, $4)`,
        ["e2e-upgrade-base-memory", userId, "remember the base upgrade", now],
      );
    }

    await pool.query(
      `INSERT INTO stream_meta (id, next_seq) VALUES ('global', 2)
       ON CONFLICT (id) DO UPDATE SET next_seq = 2`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
