import { PGlite } from "@electric-sql/pglite";
import { hashPassword } from "better-auth/crypto";
import { SCHEMA_SQL } from "../src/lib/db/ddl";

const email = (process.env.BUSYBOY_E2E_EMAIL ?? "tester@example.com").trim().toLowerCase();
const password = process.env.BUSYBOY_E2E_PASSWORD ?? "correct-horse-battery";
const passwordChangeEmail = "password@example.com";
const blockedEmail = (
  process.env.BUSYBOY_E2E_BLOCKED_EMAIL ?? "not-invited@example.com"
)
  .trim()
  .toLowerCase();
const dir = process.env.BUSYBOY_PGLITE_DIR?.trim() || ".pglite-e2e-auth";

async function provisionUser(
  db: PGlite,
  input: { id: string; accountId: string; name: string; email: string; password: string },
) {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM "user" WHERE email = $1`,
    [input.email],
  );
  if (existing.rows[0]) return;

  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, $4)`,
    [input.id, input.name, input.email, now],
  );
  await db.query(
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ($1, $2, 'credential', $2, $3, $4, $4)`,
    [input.accountId, input.id, await hashPassword(input.password), now],
  );
}

async function main() {
  const db = new PGlite(dir);
  await db.exec(SCHEMA_SQL);
  await provisionUser(db, {
    id: "e2e-tester-user",
    accountId: "e2e-tester-account",
    name: "Tester",
    email,
    password,
  });
  await provisionUser(db, {
    id: "e2e-password-user",
    accountId: "e2e-password-account",
    name: "Password",
    email: passwordChangeEmail,
    password,
  });
  await provisionUser(db, {
    id: "e2e-not-invited-user",
    accountId: "e2e-not-invited-account",
    name: "Not Invited",
    email: blockedEmail,
    password,
  });
  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
