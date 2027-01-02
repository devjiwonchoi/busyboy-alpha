const REPO_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export type TaskListGroupProject = {
  id: string;
  name: string;
  kind?: string | null;
  repoFullName?: string | null;
};

export type TaskListGroupTask = {
  projectId?: string | null;
  repoFullName?: string | null;
  projectKind?: string | null;
  projectName?: string | null;
  projectRepoFullName?: string | null;
};

export type TaskListGroup = {
  key: string;
  name: string;
  projectId: string | null;
};

export function shortRepoName(repoFullName: string): string {
  const trimmed = repoFullName.trim();
  const slash = trimmed.lastIndexOf("/");
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}

function repoFullNameOf(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return REPO_FULL_NAME.test(trimmed) ? trimmed : null;
}

export function taskRepoFullName(
  task: TaskListGroupTask,
  workspace?: TaskListGroupProject | null,
): string | null {
  return (
    repoFullNameOf(task.repoFullName) ||
    repoFullNameOf(task.projectRepoFullName) ||
    repoFullNameOf(workspace?.repoFullName) ||
    (workspace?.kind === "workspace" || task.projectKind === "workspace"
      ? repoFullNameOf(workspace?.name ?? task.projectName)
      : null)
  );
}

export function taskListGroup(
  task: TaskListGroupTask,
  listedProjects: TaskListGroupProject[],
  workspaces: TaskListGroupProject[] = [],
): TaskListGroup {
  const listed = task.projectId
    ? listedProjects.find((project) => project.id === task.projectId)
    : undefined;
  if (listed) {
    return { key: listed.id, name: listed.name, projectId: listed.id };
  }

  const workspace =
    (task.projectId ? workspaces.find((project) => project.id === task.projectId) : undefined) ??
    (task.projectId
      ? {
          id: task.projectId,
          name: task.projectName ?? "",
          kind: task.projectKind,
          repoFullName: task.projectRepoFullName,
        }
      : null);
  const repo = taskRepoFullName(task, workspace);
  if (repo) {
    return { key: `repo:${repo.toLowerCase()}`, name: shortRepoName(repo), projectId: null };
  }
  return { key: "none", name: "One-off tasks", projectId: null };
}
