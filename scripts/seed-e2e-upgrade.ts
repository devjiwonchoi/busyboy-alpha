import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { hashPassword } from "better-auth/crypto";

const email = (process.env.BUSYBOY_E2E_EMAIL ?? "tester@example.com").trim().toLowerCase();
const password = process.env.BUSYBOY_E2E_PASSWORD ?? "correct-horse-battery";
const dir = process.env.BUSYBOY_PGLITE_DIR?.trim() || ".pglite-e2e-upgrade";
const schema = fs.readFileSync(
  path.resolve("tests/fixtures/pre-37-schema.sql"),
  "utf8",
);

async function main() {
  const db = new PGlite(dir);
  await db.exec(schema);

  const userId = "e2e-upgrade-user";
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, $4)`,
    [userId, "Tester", email, now],
  );
  await db.query(
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ($1, $2, 'credential', $2, $3, $4, $4)`,
    ["e2e-upgrade-account", userId, await hashPassword(password), now],
  );
  await db.query(
    `INSERT INTO projects (id, user_id, name, created_at)
     VALUES ($1, $2, $3, $4)`,
    ["e2e-upgrade-project", userId, "Inbox", now],
  );
  await db.query(
    `INSERT INTO tasks (
       id, user_id, project_id, ref_number, intention, end_state, steps,
       priority, status, created_at, updated_at
     ) VALUES ($1, $2, $3, 1, $4, $5, $6::jsonb, 'medium', 'done', $7, $7)`,
    [
      "e2e-upgrade-task",
      userId,
      "e2e-upgrade-project",
      "Keep the old task",
      "The upgraded app still lists this task",
      JSON.stringify(["preserve"]),
      now,
    ],
  );
  await db.query(
    `INSERT INTO messages (id, user_id, seq, role, kind, content, created_at)
     VALUES ($1, $2, 1, 'user', 'user', $3, $4)`,
    ["e2e-upgrade-message", userId, "hello from the old database", now],
  );
  await db.query(
    `INSERT INTO memories (id, user_id, scope, content, created_at)
     VALUES ($1, $2, 'global', $3, $4)`,
    ["e2e-upgrade-memory", userId, "remember the upgrade", now],
  );
  await db.query(
    `INSERT INTO project_plans (
       id, user_id, project_id, status, goal, completion_criterion, milestones, created_at, updated_at
     ) VALUES ($1, $2, $3, 'approved', $4, $5, $6::jsonb, $7, $7)`,
    [
      "e2e-upgrade-plan",
      userId,
      "e2e-upgrade-project",
      "Keep the old roadmap",
      "The upgraded app still lists tasks",
      JSON.stringify([
        {
          title: "Keep the old task",
          completionCriterion: "The old task is still listed",
          tasks: [
            {
              key: "keep-old",
              intention: "Keep the old task",
              endState: "The upgraded app still lists this task",
              steps: ["preserve"],
            },
          ],
        },
      ]),
      now,
    ],
  );
  await db.query(
    `INSERT INTO stream_meta (id, next_seq) VALUES ('global', 2)
     ON CONFLICT (id) DO UPDATE SET next_seq = 2`,
  );
  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
