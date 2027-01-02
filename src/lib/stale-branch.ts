import { createScopedDb } from "@/lib/db/scoped";

const STALE_SAVED_BRANCH =
  /could not check out existing branch|saved task branch|saved branch reference|git cannot resolve|pathspec .+ did not match|unknown revision or path not in the working tree/i;

export function isStaleSavedBranchFailure(error: string): boolean {
  return STALE_SAVED_BRANCH.test(error);
}

export async function resetStaleSavedBranch(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) return null;
  await db.updateTask(taskId, {
    headBranch: null,
    headCommit: null,
    recoveryFreshSandbox: true,
  });
  await db.insertTaskEvent({
    taskId,
    type: "stale_branch_reset",
    payload: {
      previousBranch: task.headBranch,
      previousCommit: task.headCommit,
    },
  });
  return db.getTask(taskId);
}
