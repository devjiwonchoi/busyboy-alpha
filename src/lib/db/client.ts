import "server-only";

import type { PGlite } from "@electric-sql/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { Pool } from "pg";
import {
  EMAIL_VERIFIED_BOOLEAN_MIGRATION_SQL,
  EMAIL_VERIFIED_TYPE_SQL,
  GITHUB_INSTALLATION_ALLOWED_REPOS_SQL,
  GITHUB_INSTALLATION_USER_ID_SQL,
  GITHUB_INSTALLATION_USER_LOGIN_SQL,
  GITHUB_INSTALLATION_WRITABLE_REPOS_SQL,
  CONNECTOR_ACTION_ARGS_HASH_SQL,
  CONNECTOR_CONNECTION_GENERATION_SQL,
  SCHEMA_SQL,
  USER_SETTINGS_AI_GATEWAY_KEY_SQL,
  USER_SETTINGS_REMINDER_MINUTES_SQL,
  USER_SETTINGS_TIMEZONE_SQL,
  USER_SETTINGS_SHARED_CREDIT_CAP_SQL,
  USAGE_LOGS_CREDIT_SOURCE_SQL,
  USAGE_AND_DIFFICULTY_MIGRATION_SQL,
  ATTACHMENTS_TABLE_SQL,
  ATTACHMENTS_INDEX_SQL,
  ATTACHMENTS_PURPOSE_SQL,
  PUSH_SUBSCRIPTIONS_TABLE_SQL,
  PUSH_SUBSCRIPTIONS_INDEX_SQL,
  NOTIFY_EVENTS_TABLE_SQL,
  NOTIFY_EVENTS_INDEX_SQL,
  OWNER_EMAIL_VERIFIED_SQL,
  TASK_COLUMNS_SQL,
  TASK_MODEL_ADD_COLUMNS_SQL,
  TASK_PRIORITY_TO_TEXT_SQL,
  TASK_REF_BACKFILL_SQL,
  TASK_REF_CONSTRAINT_SQL,
  TASK_RETRO_CLAIMS_INDEX_SQL,
  TASK_RETRO_CLAIMS_TABLE_SQL,
  TASK_RETROS_INDEX_SQL,
  TASK_RETROS_TABLE_SQL,
  TASK_PROGRESS_TABLE_SQL,
  TASK_PROGRESS_INDEX_SQL,
  RUNNER_TABLE_SQL,
  RUNNER_INDEX_SQL,
  TASK_CHECKS_TABLE_SQL,
  TASK_CHECKS_INDEX_SQL,
  TASK_LOOP_PHASE_MIGRATION_SQL,
  TASK_CHECKS_SORT_SQL,
  TASK_CHECKS_MERGE_SQL,
  TASK_CHECKS_DROP_PROGRESS_SQL,
  TASK_CHECKS_ORDER_INDEX_SQL,
  OPEN_TASK_CARD_CLEANUP_SQL,
  OPEN_TASK_CARD_INDEX_SQL,
  OWNER_GATEWAY_BUDGET_TABLE_SQL,
  OWNER_GATEWAY_BUDGET_SEED_SQL,
  OWNER_GATEWAY_RESERVATIONS_TABLE_SQL,
  OWNER_GATEWAY_RESERVATIONS_INDEX_SQL,
  OWNER_GATEWAY_BUDGET_RESERVED_SQL,
  OWNER_GATEWAY_USER_BUDGET_TABLE_SQL,
  OWNER_GATEWAY_RESERVE_FUNCTION_DROP_SQL,
  OWNER_GATEWAY_RESERVE_FUNCTION_SQL,
  OWNER_GATEWAY_SETTLE_FUNCTION_SQL,
  OWNER_GATEWAY_SPEND_CORRECTION_SQL,
  COST_MEASUREMENT_VIEW_SQL,
  SCHEMA_INIT_LOCK_SQL,
  SCHEMA_INIT_LOCK_TIMEOUT_SQL,
  AGENT_WORK_LOG_SQL,
  TASK_STATUS_MIGRATION_SQL,
  PROJECT_MODEL_SQL,
  MESSAGE_TAINTED_ADD_SQL,
  MESSAGE_TAINTED_BACKFILL_SQL,
  MESSAGE_TAINTED_CONSTRAINT_SQL,
  MESSAGE_TAINTED_MARKER_INSERT_SQL,
  MESSAGE_TAINTED_MARKER_SELECT_SQL,
  MESSAGE_TAINTED_MARKER_TABLE_SQL,
  MESSAGE_TAINTED_NULL_SQL,
} from "./ddl";
import { backfillLegacyApprovedPlans } from "./legacy-plan-backfill";
import * as schema from "./schema";

export type AppDb = PgliteDatabase<typeof schema>;

type Cache = {
  db?: AppDb;
  ready?: Promise<AppDb>;
  pglite?: PGlite;
  pool?: Pool;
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

export function usesNeonHttpDriver(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return (
      hostname === "neon.tech" ||
      hostname.endsWith(".neon.tech") ||
      hostname.endsWith(".neon.build")
    );
  } catch {
    return url.includes("neon.tech") || url.includes("neon.build");
  }
}

function readDataType(rows: unknown): string {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const row = rows[0] as Record<string, unknown>;
  return String(row.dataType ?? row.data_type ?? "");
}

function readTaskColumns(rows: unknown): Map<string, string> {
  const columns = new Map<string, string>();
  if (!Array.isArray(rows)) return columns;
  for (const entry of rows) {
    const row = entry as Record<string, unknown>;
    const name = String(row.columnName ?? row.column_name ?? "");
    const dataType = String(row.dataType ?? row.data_type ?? "");
    if (name) columns.set(name, dataType);
  }
  return columns;
}

async function migrateEmailVerifiedColumn(
  query: (sqlText: string) => Promise<unknown>,
): Promise<void> {
  const dataType = readDataType(await query(EMAIL_VERIFIED_TYPE_SQL));
  if (dataType !== "integer") return;
  for (const statement of EMAIL_VERIFIED_BOOLEAN_MIGRATION_SQL) {
    await query(statement);
  }
}

async function migrateTaskModel(
  query: (sqlText: string) => Promise<unknown>,
): Promise<void> {
  const existing = readTaskColumns(await query(TASK_COLUMNS_SQL));
  for (const statement of TASK_MODEL_ADD_COLUMNS_SQL) {
    const added = statement.match(/ADD COLUMN IF NOT EXISTS ([a-z_]+)/i);
    if (added && existing.has(added[1])) continue;
    await query(statement);
  }

  const columns = readTaskColumns(await query(TASK_COLUMNS_SQL));
  const priorityType = columns.get("priority") ?? "";
  if (priorityType === "integer" || priorityType === "numeric" || priorityType === "bigint") {
    for (const statement of TASK_PRIORITY_TO_TEXT_SQL) {
      await query(statement);
    }
  } else {
    await query(`UPDATE tasks SET priority = CASE priority
      WHEN '1' THEN 'urgent'
      WHEN '2' THEN 'high'
      WHEN '3' THEN 'medium'
      WHEN '4' THEN 'low'
      WHEN '5' THEN 'none'
      ELSE priority
    END
    WHERE priority IN ('1', '2', '3', '4', '5')`);
  }

  for (const statement of TASK_LOOP_PHASE_MIGRATION_SQL) {
    await query(statement);
  }
  for (const statement of TASK_STATUS_MIGRATION_SQL) {
    await query(statement);
  }
  await query(TASK_REF_BACKFILL_SQL);
  for (const statement of TASK_REF_CONSTRAINT_SQL) {
    await query(statement);
  }
}

type SqlQuery = (sqlText: string) => Promise<unknown>;

let pgliteInitChain: Promise<void> = Promise.resolve();

function serializePgliteInit<T>(work: () => Promise<T>): Promise<T> {
  const run = pgliteInitChain.then(work, work);
  pgliteInitChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function withPgliteSchemaLock<T>(
  db: PGlite,
  work: (query: SqlQuery) => Promise<T>,
): Promise<T> {
  return serializePgliteInit(async () => {
    await db.exec("BEGIN");
    try {
      await db.query(SCHEMA_INIT_LOCK_TIMEOUT_SQL);
      await db.query(SCHEMA_INIT_LOCK_SQL);
      const result = await work(async (sqlText) => {
        const queryResult = await db.query(sqlText);
        return queryResult.rows;
      });
      await db.exec("COMMIT");
      return result;
    } catch (error) {
      await db.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
}

async function withPostgresSchemaLock<T>(
  url: string,
  work: (query: SqlQuery) => Promise<T>,
): Promise<T> {
  const { Client } = await import("pg");
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 5_000,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(SCHEMA_INIT_LOCK_TIMEOUT_SQL);
    await client.query(SCHEMA_INIT_LOCK_SQL);
    const result = await work(async (sqlText) => {
      const queryResult = await client.query(sqlText);
      return queryResult.rows;
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function runMigrationsInLock(query: SqlQuery): Promise<void> {
  await runMigrations(query, async (statementsToRun) => {
    for (const statement of statementsToRun) {
      await query(statement);
    }
  });
}

async function applySchemaAndMigrations(
  query: SqlQuery,
  includeSchema: boolean,
): Promise<void> {
  if (includeSchema) {
    for (const statement of statements(SCHEMA_SQL)) {
      await query(statement);
    }
  }
  await runMigrationsInLock(query);
}

async function runMigrations(
  query: (sqlText: string) => Promise<unknown>,
  runInTransaction?: (statementsToRun: readonly string[]) => Promise<void>,
): Promise<void> {
  await migrateEmailVerifiedColumn(query);
  await migrateTaskModel(query);
  await query(GITHUB_INSTALLATION_ALLOWED_REPOS_SQL);
  await query(GITHUB_INSTALLATION_WRITABLE_REPOS_SQL);
  await query(GITHUB_INSTALLATION_USER_ID_SQL);
  await query(GITHUB_INSTALLATION_USER_LOGIN_SQL);
  for (const statement of CONNECTOR_ACTION_ARGS_HASH_SQL) {
    await query(statement);
  }
  for (const statement of CONNECTOR_CONNECTION_GENERATION_SQL) {
    await query(statement);
  }
  await query(USER_SETTINGS_AI_GATEWAY_KEY_SQL);
  await query(USER_SETTINGS_REMINDER_MINUTES_SQL);
  await query(USER_SETTINGS_TIMEZONE_SQL);
  await query(USER_SETTINGS_SHARED_CREDIT_CAP_SQL);
  await query(USAGE_LOGS_CREDIT_SOURCE_SQL);
  for (const statement of USAGE_AND_DIFFICULTY_MIGRATION_SQL) {
    await query(statement);
  }
  await query(ATTACHMENTS_TABLE_SQL);
  for (const statement of ATTACHMENTS_INDEX_SQL) {
    await query(statement);
  }
  await query(TASK_RETROS_TABLE_SQL);
  for (const statement of TASK_RETROS_INDEX_SQL) {
    await query(statement);
  }
  await query(TASK_RETRO_CLAIMS_TABLE_SQL);
  for (const statement of TASK_RETRO_CLAIMS_INDEX_SQL) {
    await query(statement);
  }
  await query(ATTACHMENTS_PURPOSE_SQL);
  await query(PUSH_SUBSCRIPTIONS_TABLE_SQL);
  if (runInTransaction) {
    await runInTransaction(PUSH_SUBSCRIPTIONS_INDEX_SQL);
  } else {
    for (const statement of PUSH_SUBSCRIPTIONS_INDEX_SQL) {
      await query(statement);
    }
  }
  await query(NOTIFY_EVENTS_TABLE_SQL);
  for (const statement of NOTIFY_EVENTS_INDEX_SQL) {
    await query(statement);
  }
  await query(OWNER_EMAIL_VERIFIED_SQL);
  for (const statement of PROJECT_MODEL_SQL) {
    await query(statement);
  }
  try {
    await backfillLegacyApprovedPlans(query);
  } catch (error) {
    console.error("[busyboy] Legacy approved-plan backfill failed", error);
  }
  await migrateMessageTainted(query);
  await query(RUNNER_TABLE_SQL);
  for (const statement of RUNNER_INDEX_SQL) {
    await query(statement);
  }
  for (const statement of TASK_PROGRESS_TABLE_SQL) {
    await query(statement);
  }
  for (const statement of TASK_PROGRESS_INDEX_SQL) {
    await query(statement);
  }
  await query(TASK_CHECKS_TABLE_SQL);
  for (const statement of TASK_CHECKS_INDEX_SQL) {
    await query(statement);
  }
  await query(TASK_CHECKS_SORT_SQL);
  const progressTables = await query(`
    SELECT 1 AS present
    FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'task_progress_checks'
  `);
  if (Array.isArray(progressTables) && progressTables.length > 0) {
    await query(TASK_CHECKS_MERGE_SQL);
    await query(TASK_CHECKS_DROP_PROGRESS_SQL);
  }
  await query(TASK_CHECKS_ORDER_INDEX_SQL);
  await query(OPEN_TASK_CARD_CLEANUP_SQL);
  await query(OPEN_TASK_CARD_INDEX_SQL);
  await query(OWNER_GATEWAY_BUDGET_TABLE_SQL);
  await query(OWNER_GATEWAY_BUDGET_SEED_SQL);
  await query(OWNER_GATEWAY_RESERVATIONS_TABLE_SQL);
  await query(OWNER_GATEWAY_RESERVATIONS_INDEX_SQL);
  await query(OWNER_GATEWAY_BUDGET_RESERVED_SQL);
  await query(OWNER_GATEWAY_USER_BUDGET_TABLE_SQL);
  await query(OWNER_GATEWAY_RESERVE_FUNCTION_DROP_SQL);
  await query(OWNER_GATEWAY_RESERVE_FUNCTION_SQL);
  await query(OWNER_GATEWAY_SETTLE_FUNCTION_SQL);
  await query(OWNER_GATEWAY_SPEND_CORRECTION_SQL);
  for (const statement of AGENT_WORK_LOG_SQL) {
    await query(statement);
  }
  for (const statement of COST_MEASUREMENT_VIEW_SQL) {
    await query(statement);
  }
}

async function migrateMessageTainted(
  query: (sqlText: string) => Promise<unknown>,
): Promise<void> {
  await query(MESSAGE_TAINTED_MARKER_TABLE_SQL);
  await query(MESSAGE_TAINTED_ADD_SQL);
  const marker = await query(MESSAGE_TAINTED_MARKER_SELECT_SQL);
  if (!Array.isArray(marker) || marker.length === 0) {
    await query(MESSAGE_TAINTED_BACKFILL_SQL);
    await query(MESSAGE_TAINTED_NULL_SQL);
    await query(MESSAGE_TAINTED_MARKER_INSERT_SQL);
  }
  for (const statement of MESSAGE_TAINTED_CONSTRAINT_SQL) {
    await query(statement);
  }
}

async function queryRemote(
  url: string,
  sqlText: string,
): Promise<unknown> {
  const store = getCache();
  if (store.pool) {
    const result = await store.pool.query(sqlText);
    return result.rows;
  }
  if (usesNeonHttpDriver(url)) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return sql.query(sqlText);
  }
  const { Pool } = await import("pg");
  store.pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 5_000,
  });
  const result = await store.pool.query(sqlText);
  return result.rows;
}

export async function applyPendingAuthMigrations(): Promise<void> {
  const store = getCache();
  if (store.pglite) {
    await withPgliteSchemaLock(store.pglite, async (query) => {
      await migrateEmailVerifiedColumn(query);
      await query(OWNER_EMAIL_VERIFIED_SQL);
    });
    return;
  }
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url) return;
  await withPostgresSchemaLock(url, async (query) => {
    await migrateEmailVerifiedColumn(query);
    await query(OWNER_EMAIL_VERIFIED_SQL);
  });
}

export async function applyPendingMigrations(): Promise<void> {
  const store = getCache();
  if (store.pglite) {
    await withPgliteSchemaLock(store.pglite, (query) =>
      applySchemaAndMigrations(query, false),
    );
    return;
  }
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url) return;
  await withPostgresSchemaLock(url, (query) =>
    applySchemaAndMigrations(query, false),
  );
}

export async function bootstrapPglite(db: PGlite): Promise<void> {
  await withPgliteSchemaLock(db, (query) => applySchemaAndMigrations(query, true));
}

async function createDb(): Promise<AppDb> {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (url) {
    if (usesNeonHttpDriver(url)) {
      const { neon } = await import("@neondatabase/serverless");
      const { drizzle: drizzleNeon } = await import("drizzle-orm/neon-http");
      const sql = neon(url);
      const db = drizzleNeon(sql, { schema }) as unknown as AppDb;
      await withPostgresSchemaLock(url, (query) =>
        applySchemaAndMigrations(query, true),
      );
      return db;
    }

    const store = getCache();
    if (!store.pool) {
      const { Pool } = await import("pg");
      store.pool = new Pool({
        connectionString: url,
        connectionTimeoutMillis: 5_000,
      });
    }
    const { drizzle: drizzlePg } = await import("drizzle-orm/node-postgres");
    const db = drizzlePg(store.pool, { schema }) as unknown as AppDb;
    await withPostgresSchemaLock(url, (query) =>
      applySchemaAndMigrations(query, true),
    );
    return db;
  }

  const store = getCache();
  const inMemory =
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true" ||
    process.env.BUSYBOY_PGLITE_MEMORY === "1";
  const pgliteDir = process.env.BUSYBOY_PGLITE_DIR?.trim() || ".pglite";
  if (!store.pglite) {
    const { PGlite } = await import("@electric-sql/pglite");
    store.pglite = inMemory ? new PGlite() : new PGlite(pgliteDir);
  }
  await bootstrapPglite(store.pglite);
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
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

export async function pingDb(): Promise<void> {
  await getDb();
  const store = getCache();
  if (store.pglite) {
    await store.pglite.query("SELECT 1 AS ok");
    return;
  }
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url) {
    throw new Error("Database is not configured");
  }
  await queryRemote(url, "SELECT 1 AS ok");
}

export async function resetDbForTests(existing?: PGlite): Promise<void> {
  const store = getCache();
  if (store.pglite && store.pglite !== existing) {
    await store.pglite.close().catch(() => undefined);
  }
  if (store.pool) {
    await store.pool.end().catch(() => undefined);
  }
  cache.busyboyDb = existing ? { pglite: existing } : {};
}

export { schema };
