import { z } from "zod";
import type { ProjectPlanMilestone } from "../db/schema";
import { executionContract } from "../task-contract";

export const projectPlanTaskSchema = z.object({
  key: z.string().trim().min(1).max(80),
  intention: z.string().trim().min(1).max(2000),
  endState: z.string().trim().min(1).max(2000),
  steps: z.array(z.string().trim().min(1).max(400)).min(1).max(12),
  dependsOn: z.string().trim().max(80).nullable().optional(),
});

export const projectPlanMilestoneSchema = z.object({
  title: z.string().trim().min(1).max(200),
  completionCriterion: z.string().trim().min(1).max(2000),
  tasks: z.array(projectPlanTaskSchema).min(1).max(8),
});

export const projectRoadmapSchema = z.object({
  goal: z.string().trim().min(1).max(2000),
  completionCriterion: z.string().trim().min(1).max(2000),
  milestones: z.array(projectPlanMilestoneSchema).min(1).max(8),
});

export type ProjectRoadmapPlan = {
  goal: string;
  completionCriterion: string;
  milestones: ProjectPlanMilestone[];
};

export type RoadmapDesigner = (input: {
  projectName: string;
  message: string;
  memories: string[];
  repoContext: string;
}) => Promise<ProjectRoadmapPlan>;

let testDesigner: RoadmapDesigner | null = null;

export function setRoadmapDesignerForTests(designer: RoadmapDesigner | null) {
  testDesigner = designer;
}

export function getRoadmapDesignerForTests(): RoadmapDesigner | null {
  return testDesigner;
}

export const ROADMAP_DESIGN_INSTRUCTIONS = [
  "You design a BusyBoy project roadmap. You decide how to break the work down.",
  "Each milestone and each task must be a reviewable outcome, usually a pull request.",
  "Reading files, mapping a tree, or summarizing a repo is research inside a task, not a milestone.",
  "Do not invent a fixed pattern such as read files first and ship a slice later.",
  "Match the user's request. If the request is one README edit, one outcome task is enough.",
  "Write goal, completion criteria, titles, intentions, end states, and steps in the user's language.",
  "dependsOn is the key of a task that must finish first, or null when the task can start immediately.",
].join(" ");

export function normalizeProjectRoadmap(
  value: z.infer<typeof projectRoadmapSchema>,
): ProjectRoadmapPlan {
  return {
    goal: value.goal.trim(),
    completionCriterion: value.completionCriterion.trim(),
    milestones: value.milestones.map((milestone, milestoneIndex) => ({
      title: milestone.title.trim(),
      completionCriterion: milestone.completionCriterion.trim(),
      tasks: milestone.tasks.map((task, taskIndex) => {
        const contract = executionContract({
          intention: task.intention,
          endState: task.endState,
          steps: task.steps,
        });
        return {
          key: task.key.trim() || `task-${milestoneIndex + 1}-${taskIndex + 1}`,
          intention: contract.intention,
          endState: contract.endState,
          steps: contract.steps,
          dependsOn: task.dependsOn?.trim() || null,
        };
      }),
    })),
  };
}

export function parseProjectRoadmap(value: unknown): ProjectRoadmapPlan | null {
  const parsed = projectRoadmapSchema.safeParse(value);
  if (!parsed.success) return null;
  const roadmap = normalizeProjectRoadmap(parsed.data);
  if (roadmap.milestones.some((milestone) => milestone.tasks.some((task) => task.steps.length === 0))) {
    return null;
  }
  return roadmap;
}

export function mockProjectRoadmap(
  name: string,
  _code?: {
    repoFullName: string;
    tree: Array<{ path: string }>;
    files: Array<{ path: string }>;
    note?: string | null;
  } | null,
  message?: string,
): ProjectRoadmapPlan {
  const request = `${name}\n${message ?? ""}`;
  if (/\breadme\b/i.test(request) && /\b(local development|pnpm install|pnpm dev)\b/i.test(request)) {
    return {
      goal: "Add a Local development section to README.md.",
      completionCriterion:
        "README.md explains pnpm install, pnpm dev, and the required env var names.",
      milestones: [
        {
          title: "Document local development in README.md",
          completionCriterion:
            "A pull request updates README.md with the Local development section.",
          tasks: [
            {
              key: "readme-local-development",
              intention:
                "Add a Local development section to README.md covering pnpm install, pnpm dev, and required env var names",
              endState:
                "A pull request edits README.md with Local development, pnpm install, pnpm dev, and required env var names.",
              steps: [
                "Align the README end state",
                "Edit README.md",
                "Open a pull request",
              ],
            },
          ],
        },
      ],
    };
  }
  return {
    goal: `Deliver ${name}.`,
    completionCriterion: `${name} has a reviewable outcome ready for review.`,
    milestones: [
      {
        title: `Deliver ${name}`,
        completionCriterion: `${name} is ready for review.`,
        tasks: [
          {
            key: "deliver-outcome",
            intention: `Deliver ${name}`,
            endState: `${name} is ready for review.`,
            steps: [
              "Align the end state",
              "Carry out the work",
              "Verify the outcome against the end state",
            ],
          },
        ],
      },
    ],
  };
}
