import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { eq, sql } from "drizzle-orm";
import { getAuth, resetAuthForTests } from "@/lib/auth";
import {
  applyPendingAuthMigrations,
  getDb,
  resetDbForTests,
  schema,
} from "@/lib/db/client";
import { EMAIL_VERIFIED_TYPE_SQL, OWNER_USER_ID } from "@/lib/db/ddl";
import { provisionPasswordUser } from "@/lib/provision-user";
import { getSessionUser } from "@/lib/session";
import { EMAIL_NOT_INVITED_CODE, EMAIL_NOT_INVITED_ERROR } from "@/lib/sign-in-flow";
import { GET as getMessages } from "@/app/api/messages/route";
import { GET as getSession } from "@/app/api/session/route";
import { POST as postAuth } from "@/app/api/auth/[...all]/route";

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
    process.env.BUSYBOY_TEST_AUTH = "0";
  });

  afterEach(() => {
    process.env.BUSYBOY_TEST_AUTH = "1";
  });

  it("signs in a provisioned verified user and resolves the session", async () => {
    await provisionPasswordUser({
      email: ALLOWED_EMAIL,
      password: PASSWORD,
      name: "Tester",
      emailVerified: true,
    });
    const auth = await getAuth();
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
    expect(session?.user.emailVerified).toBe(true);

    const user = await getSessionUser(
      new Request("http://localhost/api/session", {
        headers: { cookie: cookieHeaderFrom(signedIn.headers) },
      }),
    );
    expect(user?.email).toBe(ALLOWED_EMAIL);
  });

  it("rejects public sign-up even for an allowlisted email", async () => {
    const auth = await getAuth();
    await expect(
      auth.api.signUpEmail({
        body: {
          email: ALLOWED_EMAIL,
          password: PASSWORD,
          name: "Tester",
        },
      }),
    ).rejects.toThrow();

    const response = await postAuth(
      new Request("http://localhost/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: ALLOWED_EMAIL,
          password: PASSWORD,
          name: "Tester",
        }),
      }),
    );
    expect(response.status).toBe(400);

    const db = await getDb();
    const stored = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, ALLOWED_EMAIL));
    expect(stored).toHaveLength(0);
  });

  it("rejects sign-in for a provisioned email that is not on ALLOWED_EMAILS", async () => {
    await provisionPasswordUser({
      email: BLOCKED_EMAIL,
      password: PASSWORD,
      name: "Blocked",
      emailVerified: true,
    });

    const response = await postAuth(
      new Request("http://localhost/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: BLOCKED_EMAIL,
          password: PASSWORD,
        }),
      }),
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { message?: string; code?: string };
    expect(body.message).toBe(EMAIL_NOT_INVITED_ERROR);
    expect(body.code).toBe(EMAIL_NOT_INVITED_CODE);

    const cookie = cookieHeaderFrom(response.headers);
    expect(cookie).not.toMatch(/session_token=/);

    const db = await getDb();
    const sessions = await db.select().from(schema.session);
    expect(sessions).toHaveLength(0);

    const user = await getSessionUser(
      new Request("http://localhost/api/session", {
        headers: { cookie },
      }),
    );
    expect(user).toBeNull();

    const session = await getSession(
      new Request("http://localhost/api/session", {
        headers: { cookie },
      }),
    );
    expect(session.status).toBe(401);
  });

  it("still returns 401 for a wrong password on a non-allowlisted email", async () => {
    await provisionPasswordUser({
      email: BLOCKED_EMAIL,
      password: PASSWORD,
      name: "Blocked",
      emailVerified: true,
    });
    const response = await postAuth(
      new Request("http://localhost/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: BLOCKED_EMAIL,
          password: "wrong-password-value",
        }),
      }),
    );
    expect(response.status).toBe(401);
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
  });

  it("does not grant API access to an unverified allowlisted session", async () => {
    const provisioned = await provisionPasswordUser({
      email: ALLOWED_EMAIL,
      password: PASSWORD,
      name: "Tester",
      emailVerified: false,
    });
    const auth = await getAuth();
    const signedIn = await auth.api.signInEmail({
      body: {
        email: ALLOWED_EMAIL,
        password: PASSWORD,
      },
      returnHeaders: true,
    });
    const cookie = cookieHeaderFrom(signedIn.headers);
    const user = await getSessionUser(
      new Request("http://localhost/api/session", {
        headers: { cookie },
      }),
    );
    expect(user).toBeNull();
    const response = await getMessages(
      new Request("http://localhost/api/messages", {
        headers: { cookie },
      }),
    );
    expect(response.status).toBe(401);
    expect(provisioned.id).toBeTruthy();
  });

  it("marks the owner user verified before session checks", async () => {
    const db = await getDb();
    await db.insert(schema.user).values({
      id: OWNER_USER_ID,
      name: "Owner",
      email: "owner@example.com",
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await applyPendingAuthMigrations();
    const [owner] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, OWNER_USER_ID));
    expect(owner?.emailVerified).toBe(true);
  });

  it("migrates an existing integer email_verified column", async () => {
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
