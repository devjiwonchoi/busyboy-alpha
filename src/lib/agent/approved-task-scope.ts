import "server-only";

import { createScopedDb } from "../db/scoped";
import type { ProjectPlanMilestone } from "../db/schema";
import {
  findApprovedPlanTask,
  hashProjectPlanScope,
  type ApprovedPublishScope,
  type ProjectPlanScope,
} from "./project-plan-scope";
import { taskFieldsMatchApproval } from "./task-approval";
import { historyHasTaint } from "./taint";

function planScope(input: {
  goal: string;
  completionCriterion: string;
  repoFullName: string | null;
  milestones: ProjectPlanScope["milestones"];
}): ProjectPlanScope {
  return {
    goal: input.goal,
    completionCriterion: input.completionCriterion,
    repoFullName: input.repoFullName,
    milestones: input.milestones,
  };
}

export async function bindLegacyApprovedPlan(userId: string, planId: string) {
  const db = createScopedDb(userId);
  const plan = await db.getProjectPlan(planId);
  if (!plan || plan.status !== "approved") return plan;
  if (plan.approvedHash && plan.approvedSnapshot) return plan;
  const project = await db.getProject(plan.projectId);
  const hash =
    plan.approvedHash ??
    hashProjectPlanScope(
      planScope({
        goal: plan.goal,
        completionCriterion: plan.completionCriterion,
        repoFullName: project?.repoFullName ?? null,
        milestones: plan.milestones,
      }),
    );
  return db.updateProjectPlan(planId, {
    approvedHash: hash,
    approvedSnapshot: plan.approvedSnapshot ?? plan.milestones,
  });
}

function confirmationDecision(
  confirmation: { payload?: Record<string, unknown> | null } | null,
): string | null {
  const decision = confirmation?.payload?.decision;
  return typeof decision === "string" ? decision : null;
}

export async function assertApprovedTaskScope(
  userId: string,
  taskId: string,
): Promise<ApprovedPublishScope> {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) throw new Error("Task not found");

  const project = task.projectId ? await db.getProject(task.projectId) : null;
  const repoFullName = task.repoFullName?.trim() || project?.repoFullName?.trim() || null;
  const confirmation = await db.getLatestConfirmation(taskId);
  const taskMessages = (await db.listMessages()).filter((row) => row.taskId === taskId);
  let untrustedProvenance =
    confirmation?.tainted === true || historyHasTaint(taskMessages);

  if (task.milestoneId && task.projectId) {
    const plans = await db.listProjectPlans(task.projectId);
    const found = [...plans].reverse().find((plan) => plan.status === "approved");
    if (!found) {
      throw new Error("This project task has no approved roadmap.");
    }
    const approved = (await bindLegacyApprovedPlan(userId, found.id)) ?? found;
    const snapshotMilestones = (approved.approvedSnapshot ?? approved.milestones) as ProjectPlanMilestone[];
    const currentHash = hashProjectPlanScope(
      planScope({
        goal: approved.goal,
        completionCriterion: approved.completionCriterion,
        repoFullName: project?.repoFullName ?? null,
        milestones: approved.milestones,
      }),
    );
    const snapshotHash = hashProjectPlanScope(
      planScope({
        goal: approved.goal,
        completionCriterion: approved.completionCriterion,
        repoFullName: project?.repoFullName ?? null,
        milestones: snapshotMilestones,
      }),
    );
    if (!approved.approvedHash || approved.approvedHash !== currentHash || approved.approvedHash !== snapshotHash) {
      throw new Error("The project plan changed after approval, so this task cannot run.");
    }
    const matched = findApprovedPlanTask(snapshotMilestones, {
      intention: task.intention,
      endState: task.endState,
      steps: task.steps,
    });
    const userApprovedCurrent =
      confirmationDecision(confirmation) === "approve" && taskFieldsMatchApproval(task);
    if (!matched && !userApprovedCurrent) {
      throw new Error("The task body differs from the approved roadmap.");
    }
    const scopedTask = matched ?? {
      intention: task.intention,
      endState: task.endState,
      steps: task.steps,
    };
    const planCard = (await db.listMainMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.projectPlanId === approved.id,
    );
    untrustedProvenance = untrustedProvenance || planCard?.tainted === true;
    return {
      intention: scopedTask.intention,
      endState: scopedTask.endState,
      steps: scopedTask.steps,
      repoFullName,
      untrustedProvenance,
    };
  }

  if (confirmation) {
    const payload = confirmation.payload as {
      intention?: string;
      end_state?: string;
      endState?: string;
      steps?: string[];
      decision?: string;
    } | null;
    if (payload?.decision && payload.decision !== "approve") {
      throw new Error("The task confirmation is not approved.");
    }
    if (payload?.decision === "approve" && task.approvedHash) {
      const { taskFieldsMatchApproval } = await import("./task-approval");
      if (!taskFieldsMatchApproval(task)) {
        throw new Error("The task fields differ from the approved confirmation.");
      }
    }
    if (payload?.intention && payload.intention !== task.intention) {
      throw new Error("The task intention differs from the approved confirmation.");
    }
    const approvedEndState = payload?.end_state ?? payload?.endState;
    if (approvedEndState && approvedEndState !== task.endState) {
      throw new Error("The task end state differs from the approved confirmation.");
    }
  } else if (task.approvedHash) {
    const { taskFieldsMatchApproval } = await import("./task-approval");
    if (!taskFieldsMatchApproval(task)) {
      throw new Error("The task fields differ from the approved confirmation.");
    }
  }

  return {
    intention: task.intention,
    endState: task.endState,
    steps: task.steps,
    repoFullName,
    untrustedProvenance,
  };
}

export async function assertApprovedPublishScope(input: {
  userId: string;
  taskId: string;
  intention: string;
  endState: string;
  repoFullName: string;
}): Promise<ApprovedPublishScope> {
  const scope = await assertApprovedTaskScope(input.userId, input.taskId);
  if (scope.intention !== input.intention.trim() || scope.endState !== input.endState.trim()) {
    throw new Error("The pull request fields differ from the approved task.");
  }
  if (scope.repoFullName && scope.repoFullName !== input.repoFullName) {
    throw new Error("The pull request repository differs from the approved task.");
  }
  return scope;
}
