import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./client";
import { tasks } from "./schema";

export async function findTasksByPullRequest(input: {
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
}): Promise<Array<{ id: string; userId: string }>> {
  const db = await getDb();
  if (input.prUrl) {
    const rows = await db
      .select({ id: tasks.id, userId: tasks.userId })
      .from(tasks)
      .where(eq(tasks.prUrl, input.prUrl));
    if (rows.length > 0) return rows;
  }
  if (input.prNumber && input.repoFullName) {
    return db
      .select({ id: tasks.id, userId: tasks.userId })
      .from(tasks)
      .where(
        and(
          eq(tasks.prNumber, input.prNumber),
          eq(sql`lower(${tasks.repoFullName})`, input.repoFullName.toLowerCase()),
        ),
      );
  }
  return [];
}
