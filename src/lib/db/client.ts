import "server-only";

import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { SCHEMA_SQL } from "./ddl";
import * as schema from "./schema";

export type AppDb = ReturnType<typeof drizzlePglite<typeof schema>>;

type Cache = {
  db?: AppDb;
  ready?: Promise<AppDb>;
  pglite?: PGlite;
};

const cache = globalThis as unknown as { busyboyDb?: Cache };

function getCache(): Cache {
  cache.busyboyDb ??= {};
  return cache.busyboyDb;
}

function statements(sqlText: string): string[] {
  return sqlText
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}

async function createDb(): Promise<AppDb> {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (url) {
    const sql = neon(url);
    const db = drizzleNeon(sql, { schema }) as unknown as AppDb;
    for (const statement of statements(SCHEMA_SQL)) {
      await sql.query(statement);
    }
    return db;
  }

  const store = getCache();
  const inMemory =
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true" ||
    process.env.BUSYBOY_PGLITE_MEMORY === "1";
  store.pglite ??= inMemory ? new PGlite() : new PGlite(".pglite");
  await store.pglite.exec(SCHEMA_SQL);
  return drizzlePglite(store.pglite, { schema });
}

export async function getDb(): Promise<AppDb> {
  const store = getCache();
  if (store.db) return store.db;
  store.ready ??= createDb()
    .then((db) => {
      store.db = db;
      return db;
    })
    .catch((error) => {
      store.ready = undefined;
      throw error;
    });
  return store.ready;
}

export async function resetDbForTests(): Promise<void> {
  const store = getCache();
  if (store.pglite) {
    await store.pglite.close().catch(() => undefined);
  }
  cache.busyboyDb = {};
}

export { schema };
