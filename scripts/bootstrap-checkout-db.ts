import path from "node:path";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";

type QueryFn = (sqlText: string) => Promise<unknown>;

type DdlModule = Record<string, unknown>;

function statements(sqlText: string): string[] {
  return sqlText
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}

function asSql(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asSqlList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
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

async function runSql(query: QueryFn, sqlText: string | null): Promise<void> {
  if (!sqlText) return;
  await query(sqlText);
}

async function runSqlList(query: QueryFn, values: string[]): Promise<void> {
  for (const statement of values) {
    await query(statement);
  }
}

async function migrateEmailVerifiedColumn(ddl: DdlModule, query: QueryFn): Promise<void> {
  const typeSql = asSql(ddl.EMAIL_VERIFIED_TYPE_SQL);
  if (!typeSql) return;
  const dataType = readDataType(await query(typeSql));
  if (dataType !== "integer") return;
  await runSqlList(query, asSqlList(ddl.EMAIL_VERIFIED_BOOLEAN_MIGRATION_SQL));
}

async function migrateTaskModel(ddl: DdlModule, query: QueryFn): Promise<void> {
  await runSqlList(query, asSqlList(ddl.TASK_MODEL_ADD_COLUMNS_SQL));
  const columnsSql = asSql(ddl.TASK_COLUMNS_SQL);
  if (!columnsSql) return;

  const columns = readTaskColumns(await query(columnsSql));
  const priorityType = columns.get("priority") ?? "";
  if (priorityType === "integer" || priorityType === "numeric" || priorityType === "bigint") {
    await runSqlList(query, asSqlList(ddl.TASK_PRIORITY_TO_TEXT_SQL));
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

  await runSqlList(query, asSqlList(ddl.TASK_STATUS_MIGRATION_SQL));
  await runSql(query, asSql(ddl.TASK_REF_BACKFILL_SQL));
  await runSqlList(query, asSqlList(ddl.TASK_REF_CONSTRAINT_SQL));
}

async function runMigrations(ddl: DdlModule, query: QueryFn): Promise<void> {
  await migrateEmailVerifiedColumn(ddl, query);
  await migrateTaskModel(ddl, query);
  await runSql(query, asSql(ddl.GITHUB_INSTALLATION_ALLOWED_REPOS_SQL));
  await runSql(query, asSql(ddl.GITHUB_INSTALLATION_WRITABLE_REPOS_SQL));
  await runSql(query, asSql(ddl.GITHUB_INSTALLATION_USER_ID_SQL));
  await runSql(query, asSql(ddl.GITHUB_INSTALLATION_USER_LOGIN_SQL));
  await runSqlList(query, asSqlList(ddl.CONNECTOR_ACTION_ARGS_HASH_SQL));
  await runSqlList(query, asSqlList(ddl.CONNECTOR_CONNECTION_GENERATION_SQL));
  await runSql(query, asSql(ddl.USER_SETTINGS_AI_GATEWAY_KEY_SQL));
  await runSql(query, asSql(ddl.USER_SETTINGS_REMINDER_MINUTES_SQL));
  await runSql(query, asSql(ddl.USER_SETTINGS_TIMEZONE_SQL));
  await runSql(query, asSql(ddl.USER_SETTINGS_SHARED_CREDIT_CAP_SQL));
  await runSql(query, asSql(ddl.USAGE_LOGS_CREDIT_SOURCE_SQL));
  await runSql(query, asSql(ddl.ATTACHMENTS_TABLE_SQL));
  await runSqlList(query, asSqlList(ddl.ATTACHMENTS_INDEX_SQL));
  await runSql(query, asSql(ddl.TASK_RETROS_TABLE_SQL));
  await runSqlList(query, asSqlList(ddl.TASK_RETROS_INDEX_SQL));
  await runSql(query, asSql(ddl.ATTACHMENTS_PURPOSE_SQL));
  await runSql(query, asSql(ddl.PUSH_SUBSCRIPTIONS_TABLE_SQL));
  await runSqlList(query, asSqlList(ddl.PUSH_SUBSCRIPTIONS_INDEX_SQL));
  await runSql(query, asSql(ddl.NOTIFY_EVENTS_TABLE_SQL));
  await runSqlList(query, asSqlList(ddl.NOTIFY_EVENTS_INDEX_SQL));
  await runSql(query, asSql(ddl.OWNER_EMAIL_VERIFIED_SQL));
  await runSqlList(query, asSqlList(ddl.PROJECT_MODEL_SQL));
}

async function main() {
  const checkoutRoot = path.resolve(process.env.CHECKOUT_ROOT?.trim() || process.cwd());
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url) {
    throw new Error("DATABASE_URL is required to bootstrap a checkout database");
  }

  const ddlPath = path.join(checkoutRoot, "src/lib/db/ddl.ts");
  const ddl = (await import(pathToFileURL(ddlPath).href)) as DdlModule;
  const schemaSql = asSql(ddl.SCHEMA_SQL);
  if (!schemaSql) {
    throw new Error(`SCHEMA_SQL missing from ${ddlPath}`);
  }

  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5_000 });
  const query: QueryFn = async (sqlText) => {
    const result = await pool.query(sqlText);
    return result.rows;
  };

  try {
    for (const statement of statements(schemaSql)) {
      await pool.query(statement);
    }
    await runMigrations(ddl, query);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
