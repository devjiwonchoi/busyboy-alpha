import "server-only";

import type { ScopedDb } from "./db/scoped";

export async function syncProjectMemoryAtStepBoundary(
  db: ScopedDb,
  taskId: string,
): Promise<string[]> {
  const task = await db.getTask(taskId);
  if (!task?.projectId) return [];
  const fresh = await db.listProjectMemoriesAfter(task.projectId, task.lastSeenMemoryAt);
  const latest = fresh.at(-1)?.createdAt ?? task.lastSeenMemoryAt ?? new Date();
  await db.updateTask(taskId, { lastSeenMemoryAt: latest });
  return fresh.map((row) => row.content);
}

export async function writeProjectFinding(
  db: ScopedDb,
  projectId: string | null,
  content: string,
) {
  if (!projectId) return;
  await db.insertMemory({
    scope: "project",
    projectId,
    content,
  });
}
