import { normalizeStatus, type TaskStatus } from "./task-model";
import type { ProjectPlanMilestone, ProjectStatus } from "./db/schema";

export type ProjectTaskLike = {
  id: string;
  status: string;
  intention?: string | null;
  endState?: string | null;
  milestoneId?: string | null;
  projectId?: string | null;
  parentTaskId?: string | null;
};

export type ProjectCounts = {
  total: number;
  done: number;
  inProgress: number;
  needsYou: number;
  remaining: number;
  todo: number;
};

export function projectCounts(tasks: ProjectTaskLike[]): ProjectCounts {
  const open = tasks.filter((task) => normalizeStatus(task.status) !== "canceled");
  const done = open.filter((task) => normalizeStatus(task.status) === "done").length;
  const inProgress = open.filter((task) => normalizeStatus(task.status) === "in_progress").length;
  const needsYou = open.filter((task) => normalizeStatus(task.status) === "needs_you").length;
  const todo = open.filter((task) => normalizeStatus(task.status) === "todo").length;
  return {
    total: open.length,
    done,
    inProgress,
    needsYou,
    remaining: open.length - done,
    todo,
  };
}

export function projectRowSummary(counts: ProjectCounts): string {
  const parts = [`${counts.done}/${counts.total} done`];
  if (counts.inProgress > 0) parts.push(`${counts.inProgress} in progress`);
  if (counts.needsYou > 0) {
    parts.push(`${counts.needsYou} needs you`);
  } else if (counts.remaining > 0 && counts.inProgress === 0) {
    parts.push(`${counts.remaining} remaining`);
  }
  return parts.join(" · ");
}

export function nextProjectStep(
  tasks: ProjectTaskLike[],
  fallback?: string | null,
): string {
  const ranked: TaskStatus[] = ["needs_you", "in_progress", "todo"];
  for (const status of ranked) {
    const match = tasks.find((task) => normalizeStatus(task.status) === status);
    if (!match) continue;
    const title = match.intention?.trim() || match.endState?.trim() || "Untitled task";
    if (status === "needs_you") return title;
    if (status === "in_progress") return title;
    return title;
  }
  if (tasks.length > 0 && tasks.every((task) => normalizeStatus(task.status) === "done")) {
    return "All planned tasks are done.";
  }
  return fallback?.trim() || "Waiting for a confirmed roadmap.";
}

export function milestoneProgress(
  milestoneId: string,
  tasks: ProjectTaskLike[],
): ProjectCounts {
  return projectCounts(tasks.filter((task) => task.milestoneId === milestoneId));
}

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return value === "planning" || value === "active" || value === "done" || value === "canceled";
}

export function planTaskCount(milestones: ProjectPlanMilestone[]): number {
  return milestones.reduce((sum, milestone) => sum + milestone.tasks.length, 0);
}

export function memoryLayerOf(scope: string): "global" | "agent" | "ephemeral" {
  if (scope === "global") return "global";
  if (scope === "temp") return "ephemeral";
  return "agent";
}

export function normalizeMemoryLayer(
  layer: string | null | undefined,
): "global" | "agent" | "ephemeral" | null {
  if (!layer || layer === "all") return null;
  if (layer === "projects" || layer === "agent") return "agent";
  if (layer === "global" || layer === "ephemeral") return layer;
  return null;
}

export const MEMORY_LAYER_LABELS = {
  global: "Global",
  agent: "Projects",
  ephemeral: "Ephemeral",
} as const;

export function groupProjectWork<T extends ProjectTaskLike>(tasks: T[]): {
  now: T[];
  next: T[];
  remaining: T[];
  done: T[];
} {
  const open = tasks.filter((task) => normalizeStatus(task.status) !== "canceled");
  const doneIds = new Set(
    open.filter((task) => normalizeStatus(task.status) === "done").map((task) => task.id),
  );
  const now = open.filter((task) => {
    const status = normalizeStatus(task.status);
    return status === "in_progress" || status === "needs_you";
  });
  const todo = open.filter((task) => normalizeStatus(task.status) === "todo");
  const next = todo.filter((task) => {
    return !task.parentTaskId || doneIds.has(task.parentTaskId);
  });
  const nextIds = new Set(next.map((task) => task.id));
  return {
    now,
    next,
    remaining: todo.filter((task) => !nextIds.has(task.id)),
    done: open.filter((task) => normalizeStatus(task.status) === "done"),
  };
}

export function milestoneCompletion(
  milestones: Array<{ id: string }>,
  tasks: ProjectTaskLike[],
): { completed: number; total: number; currentTitle: string | null } {
  const total = milestones.length;
  let completed = 0;
  let currentTitle: string | null = null;
  for (const milestone of milestones) {
    const counts = milestoneProgress(milestone.id, tasks);
    const done = counts.total > 0 && counts.done === counts.total;
    if (done) completed += 1;
    else if (!currentTitle && "title" in milestone) {
      currentTitle = String((milestone as { title?: string }).title ?? "") || null;
    }
  }
  return { completed, total, currentTitle };
}

export function memoryPresentation(input: {
  scope: string;
  writer?: string | null;
  kind?: string | null;
  projectName?: string | null;
}): { owner: string; source: string; sharedWith: string; title: string } {
  const layer = memoryLayerOf(input.scope);
  if (layer === "global") {
    return {
      owner: "BusyBoy",
      source: "Main",
      sharedWith: "Main, project agents",
      title: input.kind === "lesson" ? "Cross-project lesson" : "Global note",
    };
  }
  if (layer === "ephemeral") {
    return {
      owner: input.projectName || "Task",
      source: "Single task",
      sharedWith: "Project agent",
      title: input.kind === "finding" ? "Task finding" : "Ephemeral note",
    };
  }
  return {
    owner: input.projectName || "Project",
    source: "Project agent",
    sharedWith: "Main, project agent",
    title:
      input.kind === "decision"
        ? "Decision"
        : input.kind === "retro"
          ? "Retro"
          : input.kind === "handoff"
            ? "Handoff"
            : input.kind === "roadmap"
              ? "Roadmap"
              : "Project note",
  };
}
