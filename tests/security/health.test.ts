import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getHealth } from "@/app/api/health/route";
import { resetDbForTests } from "@/lib/db/client";

describe("GET /api/health", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(async () => {
    await resetDbForTests();
    process.env.BUSYBOY_TEST_AUTH = "0";
  });

  afterEach(async () => {
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    process.env.BUSYBOY_TEST_AUTH = "1";
    await resetDbForTests();
  });

  it("runs a trivial database query without requiring a session", async () => {
    const response = await getHealth();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("returns 500 when the database cannot boot", async () => {
    process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/busyboy";
    await resetDbForTests();
    const response = await getHealth();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
  });
});
