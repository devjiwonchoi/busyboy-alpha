import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { eq, sql } from "drizzle-orm";
import { getAuth, resetAuthForTests } from "@/lib/auth";
import {
  applyPendingAuthMigrations,
  getDb,
  resetDbForTests,
  schema,
} from "@/lib/db/client";
import { EMAIL_VERIFIED_TYPE_SQL } from "@/lib/db/ddl";

const ALLOWED_EMAIL = "tester@example.com";
const BLOCKED_EMAIL = "blocked@example.com";
const PASSWORD = "correct-horse-battery";

function cookieHeaderFrom(headers: Headers): string {
  const cookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  return cookies.map((value) => value.split(";")[0]?.trim()).filter(Boolean).join("; ");
}

function rowsFromExecute(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  return [];
}

describe("Better Auth email sign-up and sign-in", () => {
  beforeEach(async () => {
    resetAuthForTests();
    await resetDbForTests();
  });

  it("creates an allowlisted user, signs in, and resolves the session", async () => {
    const auth = await getAuth();

    const signedUp = await auth.api.signUpEmail({
      body: {
        email: ALLOWED_EMAIL,
        password: PASSWORD,
        name: "Tester",
      },
    });

    expect(signedUp.user.email).toBe(ALLOWED_EMAIL);
    expect(signedUp.user.emailVerified).toBe(false);
    expect(signedUp.user.id).toBeTruthy();

    const db = await getDb();
    const [stored] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, ALLOWED_EMAIL));
    expect(stored?.emailVerified).toBe(false);
    expect(typeof stored?.emailVerified).toBe("boolean");

    const signedIn = await auth.api.signInEmail({
      body: {
        email: ALLOWED_EMAIL,
        password: PASSWORD,
      },
      returnHeaders: true,
    });

    expect(signedIn.response.user.email).toBe(ALLOWED_EMAIL);
    expect(signedIn.response.token).toBeTruthy();

    const session = await auth.api.getSession({
      headers: new Headers({ cookie: cookieHeaderFrom(signedIn.headers) }),
    });
    expect(session?.user.email).toBe(ALLOWED_EMAIL);
    expect(session?.user.id).toBe(signedUp.user.id);
  });

  it("rejects sign-up for an email that is not on ALLOWED_EMAILS", async () => {
    const auth = await getAuth();

    await expect(
      auth.api.signUpEmail({
        body: {
          email: BLOCKED_EMAIL,
          password: PASSWORD,
          name: "Blocked",
        },
      }),
    ).rejects.toThrow();

    const db = await getDb();
    const stored = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, BLOCKED_EMAIL));
    expect(stored).toHaveLength(0);
  });

  it("migrates an existing integer email_verified column so sign-up still works", async () => {
    const db = await getDb();
    await db.execute(sql.raw(`ALTER TABLE "user" ALTER COLUMN email_verified DROP DEFAULT`));
    await db.execute(
      sql.raw(
        `ALTER TABLE "user" ALTER COLUMN email_verified TYPE integer USING (CASE WHEN email_verified THEN 1 ELSE 0 END)`,
      ),
    );
    await db.execute(sql.raw(`ALTER TABLE "user" ALTER COLUMN email_verified SET DEFAULT 0`));

    const before = rowsFromExecute(await db.execute(sql.raw(EMAIL_VERIFIED_TYPE_SQL)));
    expect(String(before[0]?.dataType ?? "")).toBe("integer");

    await applyPendingAuthMigrations();

    const after = rowsFromExecute(await db.execute(sql.raw(EMAIL_VERIFIED_TYPE_SQL)));
    expect(String(after[0]?.dataType ?? "")).toBe("boolean");

    resetAuthForTests();
    const auth = await getAuth();
    const signedUp = await auth.api.signUpEmail({
      body: {
        email: ALLOWED_EMAIL,
        password: PASSWORD,
        name: "Tester",
      },
    });
    expect(signedUp.user.emailVerified).toBe(false);
  });
});

describe("Better Auth PostgreSQL schema", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("matches better-auth 1.7.32 column names, types, and nullability", async () => {
    const db = await getDb();
    const rows = rowsFromExecute(
      await db.execute(sql.raw(`
        SELECT table_name AS "tableName", column_name AS "columnName",
               data_type AS "dataType", is_nullable AS "isNullable"
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name IN ('user', 'session', 'account', 'verification')
        ORDER BY table_name, ordinal_position
      `)),
    );

    const actual = Object.fromEntries(
      rows.map((row) => [
        `${row.tableName}.${row.columnName}`,
        { dataType: row.dataType, isNullable: row.isNullable },
      ]),
    );

    expect(actual).toEqual({
      "user.id": { dataType: "text", isNullable: "NO" },
      "user.name": { dataType: "text", isNullable: "NO" },
      "user.email": { dataType: "text", isNullable: "NO" },
      "user.email_verified": { dataType: "boolean", isNullable: "NO" },
      "user.image": { dataType: "text", isNullable: "YES" },
      "user.created_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "user.updated_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "session.id": { dataType: "text", isNullable: "NO" },
      "session.expires_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "session.token": { dataType: "text", isNullable: "NO" },
      "session.created_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "session.updated_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "session.ip_address": { dataType: "text", isNullable: "YES" },
      "session.user_agent": { dataType: "text", isNullable: "YES" },
      "session.user_id": { dataType: "text", isNullable: "NO" },
      "account.id": { dataType: "text", isNullable: "NO" },
      "account.account_id": { dataType: "text", isNullable: "NO" },
      "account.provider_id": { dataType: "text", isNullable: "NO" },
      "account.user_id": { dataType: "text", isNullable: "NO" },
      "account.access_token": { dataType: "text", isNullable: "YES" },
      "account.refresh_token": { dataType: "text", isNullable: "YES" },
      "account.id_token": { dataType: "text", isNullable: "YES" },
      "account.access_token_expires_at": {
        dataType: "timestamp with time zone",
        isNullable: "YES",
      },
      "account.refresh_token_expires_at": {
        dataType: "timestamp with time zone",
        isNullable: "YES",
      },
      "account.scope": { dataType: "text", isNullable: "YES" },
      "account.password": { dataType: "text", isNullable: "YES" },
      "account.created_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "account.updated_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "verification.id": { dataType: "text", isNullable: "NO" },
      "verification.identifier": { dataType: "text", isNullable: "NO" },
      "verification.value": { dataType: "text", isNullable: "NO" },
      "verification.expires_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "verification.created_at": { dataType: "timestamp with time zone", isNullable: "NO" },
      "verification.updated_at": { dataType: "timestamp with time zone", isNullable: "NO" },
    });
  });
});
