"use client";

import { FormError } from "@/components/form-error";
import { NavLink } from "@/components/nav-link";
import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
import type { ProjectListItem, TaskListItem } from "@/components/tasks-list";
import { taskHref } from "@/lib/app-routes";
import {
  classifyListTask,
  type EnrichedListTask,
  type NeedsYouRow,
} from "@/lib/tasks-list-data";
import { parseTasksView, type TasksView } from "@/lib/tasks-view";
import { useMemo, useState } from "react";

type TasksPageItem = TaskListItem & {
  refNumber?: number | null;
  shortTitle?: string | null;
  repoFullName?: string | null;
  prUrl?: string | null;
  prState?: string | null;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
  loopError?: string | null;
  updatedAt?: string | Date | null;
  listSection?: EnrichedListTask["listSection"];
  needsYouKind?: EnrichedListTask["needsYouKind"];
  actionHref?: string;
  stalled?: boolean;
};

function asEnriched(task: TasksPageItem): EnrichedListTask {
  if (task.listSection && task.shortTitle && task.actionHref) {
    return {
      ...task,
      shortTitle: task.shortTitle,
      listSection: task.listSection,
      needsYouKind: task.needsYouKind ?? null,
      actionHref: task.actionHref,
      stalled: Boolean(task.stalled),
      prState: (task.prState as EnrichedListTask["prState"]) ?? null,
    };
  }
  return classifyListTask(task);
}

function sectionIcon(
  section: "needs_you" | "stalled" | "running",
  needsYouKind?: string | null,
): StatusIconKind {
  if (section === "stalled" || needsYouKind === "retry") return "failed";
  if (section === "needs_you") return "stalled";
  return "running";
}

function StatusDot({
  section,
  needsYouKind,
}: {
  section: "needs_you" | "stalled" | "running";
  needsYouKind?: string | null;
}) {
  return (
    <span data-testid={`task-dot-${section}`} className="flex h-5 w-5 items-center justify-center">
      <StatusIcon kind={sectionIcon(section, needsYouKind)} />
    </span>
  );
}

function TaskRow({
  task,
  section,
}: {
  task: EnrichedListTask;
  section: "needs_you" | "stalled" | "running" | "queued" | "done";
}) {
  const href = task.actionHref || taskHref(task);
  return (
    <li>
      <NavLink
        href={href}
        data-testid="task-row"
        data-task-id={task.id}
        data-status={task.status}
        data-section={section}
        data-needs-you-kind={task.needsYouKind ?? undefined}
        className="tap-row -mx-2 flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
      >
        {section === "needs_you" || section === "stalled" || section === "running" ? (
          <StatusDot section={section} needsYouKind={task.needsYouKind} />
        ) : (
          <span className="h-5 w-5 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-[15px] leading-5">
          {task.shortTitle}
        </span>
        <RowChevron />
      </NavLink>
    </li>
  );
}

function CollapseGroup({
  label,
  count,
  testId,
  listTestId,
  tasks,
  section,
}: {
  label: string;
  count: number;
  testId: string;
  listTestId: string;
  tasks: EnrichedListTask[];
  section: "queued" | "done";
}) {
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <div className="mt-4">
      <button
        type="button"
        data-testid={testId}
        className="flex min-h-11 w-full cursor-pointer items-center text-left text-sm text-[var(--ui-muted-foreground)]"
        style={{ minHeight: 44 }}
        onClick={() => setOpen((current) => !current)}
      >
        {label} {count} ›
      </button>
      {open ? (
        <ul data-testid={listTestId} className="flex flex-col">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} section={section} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const width = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <span
      data-testid="project-progress"
      data-done={done}
      data-total={total}
      className="ml-auto h-1 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--ui-border)]"
      aria-label={`${done} of ${total} milestones`}
    >
      <span
        className="block h-1 rounded-full bg-[var(--ui-foreground)]"
        style={{ width: `${width}%` }}
      />
    </span>
  );
}

export function TasksPageList({
  tasks,
  projects = [],
  needsYou = [],
  view = "projects",
  loading = false,
  error = null,
  onRetry,
}: {
  tasks: TasksPageItem[];
  projects?: ProjectListItem[];
  needsYou?: NeedsYouRow[];
  view?: TasksView | string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const tasksView = parseTasksView(typeof view === "string" ? view : null);
  const classified = useMemo(() => tasks.map(asEnriched), [tasks]);
  const listedProjectIds = useMemo(
    () => new Set(projects.map((project) => project.id)),
    [projects],
  );

  const needsYouRows = useMemo(() => {
    if (needsYou.length > 0) return needsYou;
    return classified
      .filter((task) => task.listSection === "needs_you" && task.needsYouKind)
      .map((task) => ({
        id: task.id,
        kind: "task" as const,
        taskId: task.id,
        projectId: task.projectId ?? null,
        shortTitle: task.shortTitle,
        needsYouKind: task.needsYouKind!,
        actionHref: task.actionHref,
        createdAt: task.createdAt,
      }));
  }, [classified, needsYou]);

  const needsYouTaskIds = useMemo(
    () => new Set(needsYouRows.map((row) => row.taskId).filter(Boolean)),
    [needsYouRows],
  );

  const stalled = classified.filter(
    (task) => task.listSection === "stalled" && !needsYouTaskIds.has(task.id),
  );
  const running = classified.filter(
    (task) => task.listSection === "running" && !needsYouTaskIds.has(task.id),
  );
  const queued = classified.filter((task) => task.listSection === "queued");
  const done = classified.filter((task) => task.listSection === "done");

  const projectGroups = useMemo(() => {
    const groups = projects.map((project) => {
      const projectTasks = classified.filter((task) => task.projectId === project.id);
      const active = projectTasks.filter(
        (task) =>
          (task.listSection === "stalled" || task.listSection === "running") &&
          !needsYouTaskIds.has(task.id),
      );
      const stalledFirst = [...active].sort((a, b) => {
        if (a.listSection === b.listSection) return 0;
        return a.listSection === "stalled" ? -1 : 1;
      });
      return {
        project,
        tasks: stalledFirst,
        stalled: stalledFirst.some((task) => task.listSection === "stalled"),
        done: project.milestoneCompleted ?? 0,
        total: project.milestoneTotal ?? 0,
      };
    });
    groups.sort((a, b) => Number(b.stalled) - Number(a.stalled));
    const other = classified.filter(
      (task) =>
        (!task.projectId || !listedProjectIds.has(task.projectId)) &&
        (task.listSection === "stalled" || task.listSection === "running") &&
        !needsYouTaskIds.has(task.id),
    );
    return {
      groups: groups.filter(
        (group) =>
          group.tasks.length > 0 ||
          classified.some((task) => task.projectId === group.project.id),
      ),
      other,
    };
  }, [classified, listedProjectIds, needsYouTaskIds, projects]);

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[540px] flex-1 flex-col overflow-y-auto px-5 pt-4 pb-8">
        <div className="mb-5 flex items-center gap-3">
          <h1 className="text-[28px] leading-none font-semibold tracking-[-0.03em]">
            Tasks
          </h1>
          <nav
            aria-label="Task views"
            className="ml-auto flex items-center rounded-full bg-[var(--ui-muted)] p-1 text-sm"
          >
            <NavLink
              href="/tasks?view=projects"
              data-testid="tasks-view-projects"
              aria-current={tasksView === "projects" ? "page" : undefined}
              className={`flex min-h-9 items-center justify-center rounded-full px-3 ${
                tasksView === "projects"
                  ? "bg-[var(--ui-background)] font-semibold text-[var(--ui-foreground)]"
                  : "text-[var(--ui-muted-foreground)]"
              }`}
            >
              Projects
            </NavLink>
            <NavLink
              href="/tasks?view=all"
              data-testid="tasks-view-all"
              aria-current={tasksView === "all" ? "page" : undefined}
              className={`flex min-h-9 items-center justify-center rounded-full px-3 ${
                tasksView === "all"
                  ? "bg-[var(--ui-background)] font-semibold text-[var(--ui-foreground)]"
                  : "text-[var(--ui-muted-foreground)]"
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
        ) : (
          <div data-testid={tasksView === "all" ? "tasks-list" : "projects-list"}>
            <section data-testid="needs-you-section" className="mb-5">
              <h2 className="mb-1 text-sm text-[var(--ui-muted-foreground)]">Needs you</h2>
              {needsYouRows.length === 0 ? (
                <p
                  data-testid="needs-you-clear"
                  className="py-2 text-sm text-[var(--ui-muted-foreground)]"
                >
                  All clear
                </p>
              ) : (
                <ul className="flex flex-col">
                  {needsYouRows.map((row) => (
                    <li key={`${row.kind}-${row.id}`}>
                      <NavLink
                        href={row.actionHref}
                        data-testid="task-row"
                        data-task-id={row.taskId ?? row.id}
                        data-section="needs_you"
                        data-needs-you-kind={row.needsYouKind}
                        className="tap-row -mx-2 flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
                      >
                        <StatusDot section="needs_you" needsYouKind={row.needsYouKind} />
                        <span className="min-w-0 flex-1 truncate text-[15px] leading-5">
                          {row.shortTitle}
                        </span>
                        <RowChevron />
                      </NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {tasksView === "all" ? (
              <>
                {stalled.length > 0 ? (
                  <ul data-testid="stalled-list" className="mb-3 flex flex-col">
                    {stalled.map((task) => (
                      <TaskRow key={task.id} task={task} section="stalled" />
                    ))}
                  </ul>
                ) : null}
                {running.length > 0 ? (
                  <ul data-testid="running-list" className="flex flex-col">
                    {running.map((task) => (
                      <TaskRow key={task.id} task={task} section="running" />
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <div className="flex flex-col gap-5">
                {projectGroups.groups.map((group) => (
                  <section
                    key={group.project.id}
                    data-testid="project-group"
                    data-project-id={group.project.id}
                  >
                    <div className="mb-1 flex items-center gap-3">
                      <NavLink
                        href={`/projects/${group.project.id}`}
                        data-testid="project-row"
                        data-project-id={group.project.id}
                        className="min-w-0 truncate text-sm text-[var(--ui-muted-foreground)]"
                      >
                        {group.project.name}
                      </NavLink>
                      <ProgressBar done={group.done} total={group.total} />
                    </div>
                    <ul className="flex flex-col">
                      {group.tasks.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          section={task.listSection === "stalled" ? "stalled" : "running"}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
                {projectGroups.other.length > 0 ? (
                  <section data-testid="standalone-tasks">
                    <h2 className="mb-1 text-sm text-[var(--ui-muted-foreground)]">Other</h2>
                    <ul data-testid="tasks-list" className="flex flex-col">
                      {projectGroups.other.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          section={task.listSection === "stalled" ? "stalled" : "running"}
                        />
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            )}

            <CollapseGroup
              label="Queued"
              count={queued.length}
              testId="queued-toggle"
              listTestId="queued-tasks-list"
              tasks={queued}
              section="queued"
            />
            <CollapseGroup
              label="Done"
              count={done.length}
              testId="closed-toggle"
              listTestId="done-tasks-list"
              tasks={done}
              section="done"
            />
          </div>
        )}
      </div>
    </div>
  );
}
