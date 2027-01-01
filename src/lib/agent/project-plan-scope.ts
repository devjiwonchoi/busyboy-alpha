import { createHash } from "node:crypto";
import type { ProjectPlanMilestone } from "../db/schema";

export type ProjectPlanScope = {
  goal: string;
  completionCriterion: string;
  repoFullName: string | null;
  milestones: ProjectPlanMilestone[];
};

export type ApprovedPublishScope = {
  intention: string;
  endState: string;
  steps: string[];
  repoFullName: string | null;
  untrustedProvenance: boolean;
};

function normalizeTask(task: ProjectPlanMilestone["tasks"][number]) {
  return {
    key: task.key.trim(),
    intention: task.intention.trim(),
    endState: task.endState.trim(),
    steps: task.steps.map((step) => step.trim()).filter(Boolean),
    dependsOn: task.dependsOn?.trim() || null,
  };
}

export function canonicalizeProjectPlanScope(input: ProjectPlanScope): ProjectPlanScope {
  return {
    goal: input.goal.trim(),
    completionCriterion: input.completionCriterion.trim(),
    repoFullName: input.repoFullName?.trim() || null,
    milestones: input.milestones.map((milestone) => ({
      title: milestone.title.trim(),
      completionCriterion: milestone.completionCriterion.trim(),
      tasks: milestone.tasks.map(normalizeTask),
    })),
  };
}

export function hashProjectPlanScope(input: ProjectPlanScope): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeProjectPlanScope(input)))
    .digest("hex");
}

export function projectPlanScopesEqual(left: ProjectPlanScope, right: ProjectPlanScope): boolean {
  return hashProjectPlanScope(left) === hashProjectPlanScope(right);
}

export function findApprovedPlanTask(
  milestones: ProjectPlanMilestone[],
  task: { intention: string; endState: string; steps: string[] },
) {
  const intention = task.intention.trim();
  const endState = task.endState.trim();
  const steps = task.steps.map((step) => step.trim()).filter(Boolean);
  for (const milestone of milestones) {
    for (const planTask of milestone.tasks) {
      const planned = normalizeTask(planTask);
      if (
        planned.intention === intention &&
        planned.endState === endState &&
        planned.steps.join("\n") === steps.join("\n")
      ) {
        return planned;
      }
    }
  }
  return null;
}

export function buildApprovedPrBody(input: {
  intention: string;
  endState: string;
  repoFullName: string;
  changedFiles: string[];
  screenshotLinks?: string[];
  untrustedProvenance: boolean;
}): string {
  const screenshots = (input.screenshotLinks ?? []).filter(Boolean);
  return [
    `Approved intention: ${input.intention.trim()}`,
    `Approved end state: ${input.endState.trim()}`,
    `Repository: ${input.repoFullName.trim()}`,
    "",
    "Changed files:",
    ...input.changedFiles.map((path) => `- ${path}`),
    ...(screenshots.length > 0
      ? ["", "Screenshots (sign in to BusyBoy to view):", ...screenshots.map((link) => `- ${link}`)]
      : []),
    "",
    input.untrustedProvenance
      ? "Provenance: untrusted repository or tool content was present for this task."
      : "Provenance: reviewed task fields only.",
  ].join("\n");
}
