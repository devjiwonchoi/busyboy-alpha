import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { agentRuns, tasks, usageLogs } from "./db/schema";
import { getUsageContext } from "./usage-context";

export async function attributeCurrentTurnToTask(
  userId: string,
  taskId: string,
): Promise<void> {
  const context = getUsageContext();
  if (!context || context.userId !== userId) return;
  const turn = context.turn;
  context.taskId = taskId;
  if (!turn) return;

  const firstTask = turn.createdTaskIds.length === 0;
  if (!turn.createdTaskIds.includes(taskId)) turn.createdTaskIds.push(taskId);
  if (!firstTask) return;

  const usageIds = [...turn.pendingUsageIds];
  const runIds = [...turn.pendingRunIds];
  turn.pendingUsageIds = [];
  turn.pendingRunIds = [];
  if (usageIds.length === 0 && runIds.length === 0) return;

  const db = await getDb();
  if (usageIds.length > 0) {
    const attributed = await db
      .update(usageLogs)
      .set({ taskId })
      .where(
        and(
          eq(usageLogs.userId, userId),
          inArray(usageLogs.id, usageIds),
          isNull(usageLogs.taskId),
        ),
      )
      .returning({
        costUsd: usageLogs.costUsd,
        totalTokens: usageLogs.totalTokens,
      });
    const costUsd = attributed.reduce((sum, row) => sum + Number(row.costUsd ?? 0), 0);
    const tokens = attributed.reduce((sum, row) => sum + Number(row.totalTokens ?? 0), 0);
    if (costUsd !== 0 || tokens !== 0) {
      await db
        .update(tasks)
        .set({
          tokensUsed: sql`${tasks.tokensUsed} + ${tokens}`,
          costUsd: sql`${tasks.costUsd} + ${costUsd}`,
          updatedAt: new Date(),
        })
        .where(and(eq(tasks.userId, userId), eq(tasks.id, taskId)));
    }
  }
  if (runIds.length > 0) {
    await db
      .update(agentRuns)
      .set({ taskId })
      .where(
        and(
          eq(agentRuns.userId, userId),
          inArray(agentRuns.id, runIds),
          isNull(agentRuns.taskId),
        ),
      );
  }
}
