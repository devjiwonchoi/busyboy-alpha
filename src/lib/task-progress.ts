import "server-only";

import { and, eq } from "drizzle-orm";
import { createScopedDb } from "@/lib/db/scoped";
import { getDb } from "@/lib/db/client";
import { taskChecks, taskSteps } from "@/lib/db/schema";
import { progressStatusToStored } from "@/lib/task-check-rows";
import { newId } from "@/lib/ids";
import { canRetryTask } from "@/lib/confirmation-card";
import { isTaskStalled } from "@/lib/tasks-list-data";
import { normalizeStatus } from "@/lib/task-model";
import {
  checkerForCriterion,
  deriveNeedsYouAction,
  isGithubConnectWait,
  splitEndStateChecks,
} from "@/lib/task-progress-model";
import { recoveringState } from "@/lib/needs-you-action";
import type {
  TaskProgressCheckChecker as TaskCheckChecker,
  TaskProgressCheckStatus as TaskCheckStatus,
  TaskStepStatus,
} from "@/lib/db/schema";

export {
  checkerForCriterion,
  deriveNeedsYouAction,
  loopStepperIndex,
  splitEndStateChecks,
} from "@/lib/task-progress-model";
export type { NeedsYouAction } from "@/lib/task-progress-model";

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const code =
      current && typeof current === "object" && "code" in current
        ? String((current as { code?: unknown }).code ?? "")
        : "";
    const message = current instanceof Error ? current.message : String(current ?? "");
    if (code === "23505" || /duplicate key|unique constraint/i.test(message)) return true;
    current =
      current && typeof current === "object" && "cause" in current
        ? (current as { cause?: unknown }).cause
        : null;
  }
  return false;
}

function stepStatusFor(input: {
  index: number;
  currentStep: number;
  taskStatus: string;
  stalled: boolean;
  failed: boolean;
  recovering: boolean;
}): TaskStepStatus {
  if (input.taskStatus === "done" || input.taskStatus === "ready_for_review") return "done";
  if (input.index < input.currentStep) return "done";
  if (input.failed && input.index === input.currentStep) return "failed";
  if (input.index > input.currentStep) return "pending";
  if (input.failed) return "failed";
  if (input.stalled) return "stalled";
  if (input.recovering || input.taskStatus === "in_progress") return "running";
  if (
    input.taskStatus === "needs_you" &&
    input.index === input.currentStep &&
    input.currentStep > 0
  ) {
    return "running";
  }
  return "pending";
}

function checkStatusFor(input: {
  checker: TaskCheckChecker;
  taskStatus: string;
  failed: boolean;
}): { status: TaskCheckStatus; howChecked: string | null; checkedAt: Date | null } {
  void input.failed;
  if (input.taskStatus === "done" || input.taskStatus === "ready_for_review") {
    if (input.checker === "human" && input.taskStatus === "ready_for_review") {
      return {
        status: "pending",
        howChecked: "Waiting for you to verify.",
        checkedAt: null,
      };
    }
    return {
      status: "pass",
      howChecked:
        input.checker === "human"
          ? "Marked passed after the task finished."
          : "Automatic check after the worker finished.",
      checkedAt: new Date(),
    };
  }
  return { status: "pending", howChecked: null, checkedAt: null };
}

export async function syncTaskProgress(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) return null;
  const sql = await getDb();
  const stalled = isTaskStalled(task);
  const status = normalizeStatus(task.status);
  const recovering = recoveringState(task);
  const waitingOnGithub = isGithubConnectWait(task);
  const failed =
    !waitingOnGithub &&
    (String(task.status) === "failed" ||
      Boolean(task.needsYouAction) ||
      (status === "needs_you" && canRetryTask({ ...task, stalled })));
  const now = new Date();

  const existingSteps = await db.listTaskSteps(taskId);
  for (const [index, title] of task.steps.entries()) {
    const nextStatus = stepStatusFor({
      index,
      currentStep: task.currentStep,
      taskStatus: status,
      stalled,
      failed,
      recovering: Boolean(recovering),
    });
    const current = existingSteps.find((row) => row.sortOrder === index);
    const recoveryNote =
      recovering && index === task.currentStep
        ? `Recovering · ${recovering.description.replace(/\.$/, "").replace(/^./, (ch) => ch.toLowerCase())} (attempt ${recovering.attempt})`
        : null;
    if (!current) {
      try {
        await sql.insert(taskSteps).values({
          id: newId(),
          userId,
          taskId,
          sortOrder: index,
          title,
          status: nextStatus,
          recoveryNote,
          startedAt: nextStatus === "pending" ? null : now,
          finishedAt: nextStatus === "done" || nextStatus === "failed" ? now : null,
          updatedAt: now,
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
      continue;
    }
    if (
      current.title !== title ||
      current.status !== nextStatus ||
      (current.recoveryNote ?? null) !== recoveryNote
    ) {
      await sql
        .update(taskSteps)
        .set({
          title,
          status: nextStatus,
          recoveryNote,
          startedAt: current.startedAt ?? (nextStatus === "pending" ? null : now),
          finishedAt:
            nextStatus === "done" || nextStatus === "failed"
              ? (current.finishedAt ?? now)
              : null,
          updatedAt: now,
        })
        .where(and(eq(taskSteps.userId, userId), eq(taskSteps.id, current.id)));
    }
  }
  for (const extra of existingSteps.filter((row) => row.sortOrder >= task.steps.length)) {
    await sql
      .delete(taskSteps)
      .where(and(eq(taskSteps.userId, userId), eq(taskSteps.id, extra.id)));
  }

  const criteria = splitEndStateChecks(task.endState);
  const existingChecks = await db.listTaskProgressChecks(taskId);
  for (const [index, criterion] of criteria.entries()) {
    const checker = checkerForCriterion(criterion);
    const derived = checkStatusFor({ checker, taskStatus: status, failed });
    const current = existingChecks.find((row) => row.sortOrder === index);
    if (!current) {
      try {
        await sql.insert(taskChecks).values({
          id: newId(),
          userId,
          taskId,
          sortOrder: index,
          text: criterion,
          status: progressStatusToStored(derived.status),
          kind: checker,
          checkedAt: derived.checkedAt,
          howChecked: derived.howChecked,
          evidence: [],
          updatedAt: now,
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
      continue;
    }
    if (current.criterion !== criterion || current.checker !== checker) {
      await sql
        .update(taskChecks)
        .set({
          text: criterion,
          kind: checker,
          updatedAt: now,
        })
        .where(and(eq(taskChecks.userId, userId), eq(taskChecks.id, current.id)));
    }
    if (
      current.status === "fail" &&
      current.howChecked === "Automatic check failed with the task."
    ) {
      await sql
        .update(taskChecks)
        .set({
          status: "pending",
          howChecked: null,
          checkedAt: null,
          updatedAt: now,
        })
        .where(and(eq(taskChecks.userId, userId), eq(taskChecks.id, current.id)));
      continue;
    }
    if (current.status === "pending" && derived.status !== "pending") {
      await sql
        .update(taskChecks)
        .set({
          status: progressStatusToStored(derived.status),
          howChecked: derived.howChecked,
          checkedAt: derived.checkedAt,
          updatedAt: now,
        })
        .where(and(eq(taskChecks.userId, userId), eq(taskChecks.id, current.id)));
    }
  }
  for (const extra of existingChecks.filter((row) => row.sortOrder >= criteria.length)) {
    await sql
      .delete(taskChecks)
      .where(and(eq(taskChecks.userId, userId), eq(taskChecks.id, extra.id)));
  }

  const checks = await db.listTaskProgressChecks(taskId);
  const githubConnected = await import("@/lib/github-connection").then((mod) =>
    mod.userHasGithubConnection(userId),
  );
  const action = deriveNeedsYouAction({
    ...task,
    stalled,
    recovering,
    checks,
    githubConnected,
  });

  return {
    steps: await db.listTaskSteps(taskId),
    checks,
    action,
  };
}
