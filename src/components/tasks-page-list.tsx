"use client";

import { FormError } from "@/components/form-error";
import { NavLink } from "@/components/nav-link";
import type { ProjectListItem, TaskListItem } from "@/components/tasks-list";
import { taskHref } from "@/lib/app-routes";
import { projectCounts } from "@/lib/project-model";
import { parseGithubPullUrl } from "@/lib/task-result";
import { taskTitle } from "@/lib/task-model";
import {
  isDoneTask,
  isNeedsYouTask,
  parseTasksView,
  sortAllViewTasks,
  taskStateLabel,
  type TasksView,
} from "@/lib/tasks-view";
import { useMemo, useState } from "react";

type TasksPageItem = TaskListItem & {
  refNumber?: number | null;
  prUrl?: string | null;
};

function statusClass(status: string) {
  if (isNeedsYouTask(status) || status === "failed") return "text-[var(--ui-destructive)]";
  if (status === "in_progress") return "text-[var(--ui-foreground)]";
  return "text-[var(--ui-muted-foreground)]";
}

function TaskRow({
  task,
  projectName,
}: {
  task: TasksPageItem;
  projectName?: string | null;
}) {
  const pr = parseGithubPullUrl(task.prUrl);
  const needsYou = isNeedsYouTask(task.status);
  return (
    <li className="flex min-h-[52px] items-start gap-3 border-b border-[var(--ui-border)] py-3.5 last:border-b-0 md:items-center">
      <NavLink
        href={taskHref(task)}
        data-testid="task-row"
        data-task-id={task.id}
        data-status={task.status}
        className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-center md:gap-4"
      >
        <span className="min-w-0 flex-1 break-words text-[16px] leading-[1.35]">
          {taskTitle(task)}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm md:shrink-0 md:justify-end">
          {projectName ? (
            <span data-testid="task-row-project" className="break-words text-[var(--ui-muted-foreground)]">
              {projectName}
            </span>
          ) : null}
          <span
            data-testid="task-row-state"
            className={`inline-flex items-center gap-1.5 ${statusClass(task.status)}`}
          >
            {needsYou ? (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ui-destructive)]" aria-hidden />
            ) : statusClass(task.status) === "text-[var(--ui-foreground)]" ? (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ui-primary)]" aria-hidden />
            ) : null}
            {taskStateLabel(task.status)}
          </span>
        </span>
      </NavLink>
      {pr ? (
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          data-testid="task-row-pr"
          className="shrink-0 pt-0.5 text-sm font-medium text-[var(--ui-foreground)] hover:underline md:pt-0"
        >
          PR #{pr.number}
        </a>
      ) : null}
    </li>
  );
}

function DoneGroup({
  tasks,
  projectNames,
  showProject,
}: {
  tasks: TasksPageItem[];
  projectNames: Map<string, string>;
  showProject: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (tasks.length === 0) return null;
  return (
    <div className="mt-1">
      <button
        type="button"
        data-testid="closed-toggle"
        className="min-h-11 cursor-pointer text-left text-sm text-[var(--ui-muted-foreground)]"
        style={{ minHeight: 44 }}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "Hide done" : `${tasks.length} done`}
      </button>
      {open ? (
        <ul data-testid="done-tasks-list" className="flex flex-col">
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              projectName={
                showProject
                  ? (task.projectId ? projectNames.get(task.projectId) : null) ?? null
                  : null
              }
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ProjectHeading({
  project,
  done,
  total,
  needsYou,
}: {
  project: ProjectListItem;
  done: number;
  total: number;
  needsYou: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <NavLink
        href={`/projects/${project.id}`}
        data-testid="project-row"
        data-project-id={project.id}
        className="flex min-w-0 flex-1 items-center gap-2 text-[18px] font-semibold leading-[1.35] hover:underline hover:underline-offset-[3px]"
      >
        <span className="min-w-0 break-words">{project.name}</span>
        {needsYou ? (
          <span
            data-testid="project-needs-you"
            className="h-2 w-2 shrink-0 rounded-full bg-[var(--ui-destructive)]"
            aria-label="Needs you"
          />
        ) : null}
        <span aria-hidden className="text-[var(--ui-muted-foreground)]">
          ›
        </span>
      </NavLink>
      <span
        data-testid="project-progress"
        className="shrink-0 text-sm text-[var(--ui-muted-foreground)]"
      >
        {done}/{total}
      </span>
    </div>
  );
}

export function TasksPageList({
  tasks,
  projects = [],
  view = "projects",
  loading = false,
  error = null,
  onRetry,
}: {
  tasks: TasksPageItem[];
  projects?: ProjectListItem[];
  view?: TasksView | string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const tasksView = parseTasksView(typeof view === "string" ? view : null);
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );
  const listedProjectIds = useMemo(
    () => new Set(projects.map((project) => project.id)),
    [projects],
  );

  const openTasks = tasks.filter((task) => !isDoneTask(task.status));
  const doneTasks = sortAllViewTasks(tasks.filter((task) => isDoneTask(task.status)));
  const allOpen = sortAllViewTasks(openTasks);

  const standaloneOpen = openTasks.filter(
    (task) => !task.projectId || !listedProjectIds.has(task.projectId),
  );
  const standaloneDone = doneTasks.filter(
    (task) => !task.projectId || !listedProjectIds.has(task.projectId),
  );

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[860px] flex-1 flex-col overflow-y-auto px-5 pt-2 pb-8 md:px-10 md:pt-12">
        <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-center">
          <h1 className="text-[34px] leading-[1.15] font-semibold tracking-[-0.035em] md:text-[40px]">
            Tasks
          </h1>
          <nav
            aria-label="Task views"
            className="flex w-full items-center rounded-full bg-[var(--ui-muted)] p-1 text-sm md:ml-auto md:w-auto"
          >
            <NavLink
              href="/tasks?view=projects"
              data-testid="tasks-view-projects"
              aria-current={tasksView === "projects" ? "page" : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-full px-4 md:flex-none ${
                tasksView === "projects"
                  ? "bg-[var(--ui-background)] font-semibold text-[var(--ui-foreground)] shadow-sm"
                  : "text-[var(--ui-muted-foreground)] hover:text-[var(--ui-foreground)]"
              }`}
            >
              Projects
            </NavLink>
            <NavLink
              href="/tasks?view=all"
              data-testid="tasks-view-all"
              aria-current={tasksView === "all" ? "page" : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-full px-4 md:flex-none ${
                tasksView === "all"
                  ? "bg-[var(--ui-background)] font-semibold text-[var(--ui-foreground)] shadow-sm"
                  : "text-[var(--ui-muted-foreground)] hover:text-[var(--ui-foreground)]"
              }`}
            >
              All
            </NavLink>
          </nav>
        </div>

        {loading ? (
          <p data-testid="tasks-loading" className="py-6 text-sm text-[var(--ui-muted-foreground)]">
            Loading tasks…
          </p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-6">
            <FormError data-testid="tasks-error">{error}</FormError>
            {onRetry ? (
              <button
                type="button"
                data-testid="tasks-retry"
                className="min-h-11 cursor-pointer text-sm"
                style={{ minHeight: 44 }}
                onClick={onRetry}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : tasksView === "all" ? (
          allOpen.length === 0 && doneTasks.length === 0 ? (
            <p className="py-6 text-sm text-[var(--ui-muted-foreground)]">No tasks yet.</p>
          ) : (
            <div data-testid="tasks-list">
              <ul className="flex flex-col">
                {allOpen.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    projectName={
                      task.projectId ? (projectNames.get(task.projectId) ?? null) : null
                    }
                  />
                ))}
              </ul>
              <DoneGroup
                tasks={doneTasks}
                projectNames={projectNames}
                showProject
              />
            </div>
          )
        ) : projects.length === 0 &&
          standaloneOpen.length === 0 &&
          standaloneDone.length === 0 ? (
          <p className="py-6 text-sm text-[var(--ui-muted-foreground)]">No tasks yet.</p>
        ) : (
          <div data-testid="projects-list" className="flex flex-col gap-8">
            {projects.map((project) => {
              const projectTasks = tasks.filter((task) => task.projectId === project.id);
              const counts = projectCounts(projectTasks);
              const open = sortAllViewTasks(
                projectTasks.filter((task) => !isDoneTask(task.status)),
              );
              const done = sortAllViewTasks(
                projectTasks.filter((task) => isDoneTask(task.status)),
              );
              const needsYou = projectTasks.some((task) => isNeedsYouTask(task.status));
              return (
                <section
                  key={project.id}
                  data-testid="project-group"
                  data-project-id={project.id}
                >
                  <ProjectHeading
                    project={project}
                    done={counts.done}
                    total={counts.total}
                    needsYou={needsYou}
                  />
                  {open.length > 0 ? (
                    <ul className="mt-2 flex flex-col">
                      {open.map((task) => (
                        <TaskRow key={task.id} task={task} />
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--ui-muted-foreground)]">No open tasks.</p>
                  )}
                  <DoneGroup
                    tasks={done}
                    projectNames={projectNames}
                    showProject={false}
                  />
                </section>
              );
            })}

            {standaloneOpen.length > 0 || standaloneDone.length > 0 ? (
              <section data-testid="standalone-tasks">
                <h2 className="text-[17px] font-semibold leading-[1.35]">Other</h2>
                {standaloneOpen.length > 0 ? (
                  <ul data-testid="tasks-list" className="mt-2 flex flex-col">
                    {sortAllViewTasks(standaloneOpen).map((task) => (
                      <TaskRow key={task.id} task={task} />
                    ))}
                  </ul>
                ) : null}
                <DoneGroup
                  tasks={standaloneDone}
                  projectNames={projectNames}
                  showProject={false}
                />
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
