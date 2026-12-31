import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import "../helpers";
import { bootstrapPglite } from "@/lib/db/client";
import { SCHEMA_SQL } from "@/lib/db/ddl";

const TABLE_CONSTRAINT = /^(constraint|primary|unique|foreign|check)\b/i;

function unquote(value: string): string {
  return value.replaceAll('"', "").trim();
}

function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of body) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

export function schemaSqlCreateColumns(schemaSql: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  const pattern = /CREATE TABLE IF NOT EXISTS\s+"?([a-z_]+)"?\s*\(([\s\S]*?)\);/gi;
  for (const match of schemaSql.matchAll(pattern)) {
    const columns = new Set<string>();
    for (const part of splitTopLevel(match[2])) {
      const trimmed = part.trim();
      if (!trimmed || TABLE_CONSTRAINT.test(trimmed)) continue;
      const name = unquote(trimmed.split(/\s+/)[0] ?? "");
      if (name) columns.add(name);
    }
    tables.set(match[1], columns);
  }
  return tables;
}

function indexColumns(raw: string): string[] {
  return raw
    .split(",")
    .map((column) => unquote(column).split(/\s+/)[0] ?? "")
    .filter(Boolean);
}

export function schemaSqlIndexOffenders(schemaSql: string): string[] {
  const tables = schemaSqlCreateColumns(schemaSql);
  const offenders: string[] = [];
  const pattern =
    /CREATE(?: UNIQUE)? INDEX IF NOT EXISTS\s+[a-z0-9_]+\s+ON\s+"?([a-z_]+)"?\s*\(([^)]+)\)/gi;
  for (const match of schemaSql.matchAll(pattern)) {
    const table = match[1];
    const columns = tables.get(table);
    for (const column of indexColumns(match[2])) {
      if (!columns?.has(column)) {
        offenders.push(`${table}.${column}`);
      }
    }
  }
  return offenders;
}

export function schemaSqlReferenceOffenders(schemaSql: string): string[] {
  const tables = schemaSqlCreateColumns(schemaSql);
  const offenders: string[] = [];
  const pattern = /REFERENCES\s+"?([a-z_]+)"?\s*\(([^)]+)\)/gi;
  for (const match of schemaSql.matchAll(pattern)) {
    const table = match[1];
    const columns = tables.get(table);
    for (const column of indexColumns(match[2])) {
      if (!columns?.has(column)) {
        offenders.push(`${table}.${column}`);
      }
    }
  }
  return offenders;
}

export function schemaSqlConstraintOffenders(schemaSql: string): string[] {
  const tables = schemaSqlCreateColumns(schemaSql);
  const offenders: string[] = [];
  const tablePattern = /CREATE TABLE IF NOT EXISTS\s+"?([a-z_]+)"?\s*\(([\s\S]*?)\);/gi;
  for (const match of schemaSql.matchAll(tablePattern)) {
    const table = match[1];
    const columns = tables.get(table) ?? new Set<string>();
    for (const part of splitTopLevel(match[2])) {
      const trimmed = part.trim();
      const unique = trimmed.match(/^(?:CONSTRAINT\s+[a-z0-9_]+\s+)?(?:UNIQUE|PRIMARY KEY|FOREIGN KEY)\s*\(([^)]+)\)/i);
      if (!unique) continue;
      for (const column of indexColumns(unique[1])) {
        if (!columns.has(column)) offenders.push(`${table}.${column}`);
      }
    }
  }
  return offenders;
}

describe("SCHEMA_SQL structure", () => {
  it("keeps every index, constraint, and reference on columns from that table's CREATE TABLE", () => {
    expect(schemaSqlCreateColumns(SCHEMA_SQL).size).toBeGreaterThan(5);
    expect(schemaSqlIndexOffenders(SCHEMA_SQL)).toEqual([]);
    expect(schemaSqlReferenceOffenders(SCHEMA_SQL)).toEqual([]);
    expect(schemaSqlConstraintOffenders(SCHEMA_SQL)).toEqual([]);
  });

  it("detects an index that uses a column missing from the base CREATE TABLE", () => {
    const broken = `
      CREATE TABLE IF NOT EXISTS tasks (
        id text PRIMARY KEY,
        user_id text NOT NULL
      );
      CREATE INDEX IF NOT EXISTS tasks_pr_url_idx ON tasks(pr_url);
    `;
    expect(schemaSqlIndexOffenders(broken)).toEqual(["tasks.pr_url"]);
  });

  it("detects a multiline index and a reference to a missing column", () => {
    const broken = `
      CREATE TABLE IF NOT EXISTS session (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(missing_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS session_user_id_idx
        ON session(user_id);
    `;
    expect(schemaSqlIndexOffenders(broken)).toEqual([]);
    expect(schemaSqlReferenceOffenders(broken)).toEqual(["user.missing_id"]);
  });

  it("runs DB init twice in a row on a fresh database", async () => {
    const db = new PGlite();
    await bootstrapPglite(db);
    await bootstrapPglite(db);
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name IN ('user', 'tasks', 'messages')
       ORDER BY table_name`,
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "messages",
      "tasks",
      "user",
    ]);
    await db.close();
  });
});
