import "server-only";

import { createHash } from "node:crypto";
import { createScopedDb } from "../db/scoped";

export type TaskApprovalFields = {
  intention: string;
  endState: string;
  steps: string[];
};

export function hashTaskFields(task: TaskApprovalFields): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        intention: task.intention.trim(),
        endState: task.endState.trim(),
        steps: task.steps.map((step) => step.trim()).filter(Boolean),
      }),
    )
    .digest("hex");
}

export function taskFieldsMatchApproval(
  task: TaskApprovalFields & { approvedHash?: string | null },
): boolean {
  return Boolean(task.approvedHash) && task.approvedHash === hashTaskFields(task);
}

export async function recordTaskApproval(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) return null;
  return db.updateTask(taskId, { approvedHash: hashTaskFields(task) });
}

export async function clearTaskApproval(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  return db.updateTask(taskId, { approvedHash: null });
}
