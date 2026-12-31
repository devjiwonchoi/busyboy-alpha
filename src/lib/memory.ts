import "server-only";

import type { MemoryKind, MemoryWriter } from "./db/schema";
import type { ScopedDb } from "./db/scoped";

const WRITER_FOR_SCOPE: Record<string, MemoryWriter> = {
  global: "main",
  project: "project",
  temp: "worker",
};

export function assertMemoryWriter(scope: string, writer: MemoryWriter) {
  const expected = WRITER_FOR_SCOPE[scope];
  if (expected && writer !== expected) {
    throw new Error(`Only ${expected} can write ${scope} memory`);
  }
}

export async function writeLayeredMemory(
  db: ScopedDb,
  input: {
    scope: "global" | "project" | "temp";
    writer: MemoryWriter;
    content: string;
    projectId?: string | null;
    agentId?: string | null;
    taskId?: string | null;
    kind?: MemoryKind;
    expiresAt?: Date | null;
  },
) {
  assertMemoryWriter(input.scope, input.writer);
  return db.insertMemory(input);
}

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
  taskId?: string | null,
) {
  if (!projectId) return;
  await db.insertMemory({
    scope: "project",
    projectId,
    taskId: taskId ?? null,
    kind: "finding",
    writer: "project",
    content,
  });
  if (taskId) {
    await db.insertMemory({
      scope: "temp",
      projectId,
      taskId,
      kind: "finding",
      writer: "worker",
      content,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  }
}

export async function discardTaskEphemeralMemory(db: ScopedDb, taskId: string) {
  return db.deleteTempMemoriesForTask(taskId);
}
