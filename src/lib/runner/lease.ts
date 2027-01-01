import "server-only";

import { createScopedDb } from "../db/scoped";
import { TASK_LEASE_TTL_MS } from "./types";

export async function acquireTaskLease(input: {
  userId: string;
  taskId: string;
  runnerId: string;
  ttlMs?: number;
  now?: Date;
}) {
  const db = createScopedDb(input.userId);
  return db.acquireTaskLease({
    taskId: input.taskId,
    runnerId: input.runnerId,
    ttlMs: input.ttlMs ?? TASK_LEASE_TTL_MS,
    now: input.now,
  });
}

export async function renewTaskLease(input: {
  userId: string;
  taskId: string;
  runnerId: string;
  attempt: number;
  ttlMs?: number;
  now?: Date;
}) {
  const db = createScopedDb(input.userId);
  return db.renewTaskLease({
    taskId: input.taskId,
    runnerId: input.runnerId,
    attempt: input.attempt,
    ttlMs: input.ttlMs ?? TASK_LEASE_TTL_MS,
    now: input.now,
  });
}

export async function expireTaskLease(input: {
  userId: string;
  taskId: string;
  now?: Date;
}) {
  const db = createScopedDb(input.userId);
  return db.expireTaskLease({
    taskId: input.taskId,
    now: input.now,
  });
}

export async function releaseTaskLease(input: {
  userId: string;
  taskId: string;
  runnerId: string;
  attempt: number;
}) {
  const db = createScopedDb(input.userId);
  return db.releaseTaskLease(input);
}
