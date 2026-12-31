import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import "../helpers";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { SCHEMA_SQL } from "@/lib/db/ddl";

const SHARED_ENDPOINT = "https://fcm.googleapis.com/fcm/send/shared-browser";

describe("push subscription endpoint uniqueness migration", () => {
  afterEach(async () => {
    await resetDbForTests();
  });

  it("upgrades a database that already has cross-account duplicate endpoints", async () => {
    const pglite = new PGlite();
    await pglite.exec(SCHEMA_SQL);
    await pglite.exec(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id text PRIMARY KEY,
        user_id text NOT NULL,
        endpoint text NOT NULL,
        p256dh text NOT NULL,
        auth text NOT NULL,
        user_agent text,
        expiration_time timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_idx
        ON push_subscriptions(user_id, endpoint)
    `);
    await pglite.query(
      `INSERT INTO push_subscriptions
        (id, user_id, endpoint, p256dh, auth, created_at, updated_at)
       VALUES
        ($1, 'alice', $2, 'alice-p256dh-key-value-123456', 'alice-auth-key', $3, $3),
        ($4, 'bob', $2, 'bob-p256dh-key-value-12345678', 'bob-auth-keyxx', $5, $5)`,
      [
        "alice-sub",
        SHARED_ENDPOINT,
        "2026-01-01T00:00:00.000Z",
        "bob-sub",
        "2026-01-02T00:00:00.000Z",
      ],
    );

    await expect(pglite.exec(SCHEMA_SQL)).resolves.toBeDefined();

    await resetDbForTests(pglite);
    await expect(getDb()).resolves.toBeDefined();

    const remaining = await pglite.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM push_subscriptions WHERE endpoint = $1`,
      [SHARED_ENDPOINT],
    );
    expect(remaining.rows).toEqual([{ id: "bob-sub", user_id: "bob" }]);

    const indexes = await pglite.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'push_subscriptions'
       ORDER BY indexname`,
    );
    expect(indexes.rows.map((row) => row.indexname)).toContain(
      "push_subscriptions_endpoint_idx",
    );
    expect(indexes.rows.map((row) => row.indexname)).not.toContain(
      "push_subscriptions_user_endpoint_idx",
    );

    await expect(
      pglite.query(
        `INSERT INTO push_subscriptions
          (id, user_id, endpoint, p256dh, auth)
         VALUES ($1, 'alice', $2, 'alice-p256dh-key-value-123456', 'alice-auth-key')`,
        ["alice-sub-again", SHARED_ENDPOINT],
      ),
    ).rejects.toThrow();
  });
});
