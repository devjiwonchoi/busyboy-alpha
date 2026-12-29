import { PGlite } from "@electric-sql/pglite";
import { hashPassword } from "better-auth/crypto";
import { SCHEMA_SQL } from "../src/lib/db/ddl";

const email = (process.env.BUSYBOY_E2E_EMAIL ?? "tester@example.com").trim().toLowerCase();
const password = process.env.BUSYBOY_E2E_PASSWORD ?? "correct-horse-battery";
const dir = process.env.BUSYBOY_PGLITE_DIR?.trim() || ".pglite-e2e-auth";

async function main() {
  const db = new PGlite(dir);
  await db.exec(SCHEMA_SQL);
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM "user" WHERE email = $1`,
    [email],
  );
  if (existing.rows[0]) {
    await db.close();
    return;
  }

  const userId = "e2e-tester-user";
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, $4)`,
    [userId, "Tester", email, now],
  );
  await db.query(
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ($1, $2, 'credential', $2, $3, $4, $4)`,
    ["e2e-tester-account", userId, await hashPassword(password), now],
  );
  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
