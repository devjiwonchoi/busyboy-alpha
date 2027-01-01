import { hashProjectPlanScope } from "../agent/project-plan-scope";
import type { ProjectPlanMilestone } from "./schema";

type QueryFn = (sqlText: string) => Promise<unknown>;

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function asRows(result: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(result)
    ? result
    : result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)
      ? (result as { rows: unknown[] }).rows
      : [];
  return rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
}

function readString(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string") return value;
  }
  return "";
}

function readNullableString(row: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (value == null) continue;
    if (typeof value === "string") return value;
  }
  return null;
}

function parseMilestones(value: unknown): ProjectPlanMilestone[] | null {
  try {
    const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
    if (!Array.isArray(parsed)) return null;
    return parsed as ProjectPlanMilestone[];
  } catch {
    return null;
  }
}

function snapshotLiteral(value: unknown): string | null {
  try {
    const json = typeof value === "string" ? value : JSON.stringify(value);
    if (!json) return null;
    return sqlLiteral(json);
  } catch {
    return null;
  }
}

async function tableHasColumn(query: QueryFn, table: string, column: string): Promise<boolean> {
  const rows = asRows(
    await query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = ${sqlLiteral(table)}
         AND column_name = ${sqlLiteral(column)}`,
    ),
  );
  return rows.length > 0;
}

export async function backfillLegacyApprovedPlans(query: QueryFn): Promise<number> {
  const hasPlans = await tableHasColumn(query, "project_plans", "id");
  const hasHash = await tableHasColumn(query, "project_plans", "approved_hash");
  const hasSnapshot = await tableHasColumn(query, "project_plans", "approved_snapshot");
  if (!hasPlans || !hasHash || !hasSnapshot) return 0;

  const rows = asRows(
    await query(
      `SELECT p.id, p.user_id, p.goal, p.completion_criterion, p.milestones, p.approved_hash, p.approved_snapshot, pr.repo_full_name
       FROM project_plans p
       LEFT JOIN projects pr ON pr.id = p.project_id AND pr.user_id = p.user_id
       WHERE p.status = 'approved'
         AND (p.approved_hash IS NULL OR p.approved_snapshot IS NULL)`,
    ),
  );

  let updated = 0;
  for (const row of rows) {
    const id = readString(row, "id");
    const userId = readString(row, "user_id", "userId");
    if (!id || !userId) continue;
    const milestones = parseMilestones(row.milestones);
    if (!milestones) continue;
    try {
      const existingHash = readNullableString(row, "approved_hash", "approvedHash");
      const hash =
        existingHash ??
        hashProjectPlanScope({
          goal: readString(row, "goal"),
          completionCriterion: readString(row, "completion_criterion", "completionCriterion"),
          repoFullName: readNullableString(row, "repo_full_name", "repoFullName"),
          milestones,
        });
      const snapshot = snapshotLiteral(row.approved_snapshot ?? row.approvedSnapshot ?? milestones);
      if (!snapshot) continue;
      await query(
        `UPDATE project_plans
         SET approved_hash = ${sqlLiteral(hash)},
             approved_snapshot = ${snapshot}::jsonb
         WHERE id = ${sqlLiteral(id)}
           AND user_id = ${sqlLiteral(userId)}
           AND status = 'approved'
           AND (approved_hash IS NULL OR approved_snapshot IS NULL)`,
      );
      updated += 1;
    } catch (error) {
      console.error("[busyboy] Skipped legacy plan backfill", id, error);
    }
  }
  return updated;
}
