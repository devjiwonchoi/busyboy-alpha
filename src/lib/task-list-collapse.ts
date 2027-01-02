export type TaskListCollapseState = {
  collapsedProjects: Record<string, true>;
  expandedDone: Record<string, true>;
};

export function taskListCollapseKey(userId: string | null | undefined): string {
  const id = userId?.trim() || "device";
  return `busyboy.tasks.collapse.${id}`;
}

export function emptyTaskListCollapse(): TaskListCollapseState {
  return { collapsedProjects: {}, expandedDone: {} };
}

export function parseTaskListCollapse(raw: string | null): TaskListCollapseState {
  if (!raw) return emptyTaskListCollapse();
  try {
    const parsed = JSON.parse(raw) as Partial<TaskListCollapseState>;
    return {
      collapsedProjects:
        parsed.collapsedProjects && typeof parsed.collapsedProjects === "object"
          ? parsed.collapsedProjects
          : {},
      expandedDone:
        parsed.expandedDone && typeof parsed.expandedDone === "object" ? parsed.expandedDone : {},
    };
  } catch {
    return emptyTaskListCollapse();
  }
}
