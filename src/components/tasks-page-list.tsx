"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { FormError } from "@/components/form-error";
import { NavLink } from "@/components/nav-link";
import { Icon } from "@/components/icons";
import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { TaskRowActions } from "@/components/task-row-actions";
import type { ProjectListItem, TaskListItem } from "@/components/tasks-list";
import { taskHref } from "@/lib/app-routes";
import {
  classifyListTask,
  type EnrichedListTask,
  type NeedsYouRow,
} from "@/lib/tasks-list-data";
import { parseTasksView, type TasksView } from "@/lib/tasks-view";
import { useMemo, useState } from "react";
import { SectionHeader } from "@/ui/layout";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader, SettingsAction } from "@/ui/shell";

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
    <span data-testid={`task-dot-${section}`} className="flex h-icon-lg w-icon-lg items-center justify-center">
      {section === "needs_you" && needsYouKind !== "retry" ? (
        <Icon name="attention" size={24} className="text-needs" />
      ) : (
        <StatusIcon kind={sectionIcon(section, needsYouKind)} size={24} />
      )}
    </span>
  );
}

function TaskRow({
  task,
  section,
  onCancel,
  onDelete,
}: {
  task: EnrichedListTask;
  section: "needs_you" | "stalled" | "running" | "queued" | "done";
  onCancel: (taskId: string) => void;
  onDelete: (taskId: string) => void;
}) {
  const href = task.actionHref || taskHref(task);
  return (
    <li>
      <TaskRowActions
        href={href}
        testId="task-row"
        taskId={task.id}
        status={task.status}
        section={section}
        needsYouKind={task.needsYouKind ?? undefined}
        onCancel={() => onCancel(task.id)}
        onDelete={() => onDelete(task.id)}
      >
        {section === "queued" || section === "done" ? (
          <span className="flex h-icon-lg w-icon-lg shrink-0 items-center justify-center">
            <StatusIcon kind={section === "done" ? "done" : "pending"} size={24} />
          </span>
        ) : (
          <StatusDot section={section} needsYouKind={task.needsYouKind} />
        )}
        <span className="min-w-0 flex-1 truncate text-ui-body leading-ui-body">
          {task.shortTitle}
        </span>
        <RowChevron />
      </TaskRowActions>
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
  onCancel,
  onDelete,
}: {
  label: string;
  count: number;
  testId: string;
  listTestId: string;
  tasks: EnrichedListTask[];
  section: "queued" | "done";
  onCancel: (taskId: string) => void;
  onDelete: (taskId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <div className="mt-4">
      <button
        type="button"
        data-testid={testId}
        className="section-title w-full cursor-pointer text-left"
        style={{ minHeight: 44 }}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="inline-flex items-center gap-ui-1">
          {label} {count}
          <Icon name="caret-right" size={16} />
        </span>
      </button>
      {open ? (
        <ul data-testid={listTestId} className="flex flex-col">
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              section={section}
              onCancel={onCancel}
              onDelete={onDelete}
            />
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
      className="ml-auto h-1 w-8 shrink-0 overflow-hidden rounded-ui-lg bg-border"
      aria-label={`${done} of ${total} milestones`}
    >
      <span
        className="block h-1 rounded-ui-lg bg-foreground"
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
  onChanged,
}: {
  tasks: TasksPageItem[];
  projects?: ProjectListItem[];
  needsYou?: NeedsYouRow[];
  view?: TasksView | string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onChanged?: () => void;
}) {
  const tasksView = parseTasksView(typeof view === "string" ? view : null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  async function cancelTask(taskId: string) {
    await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" });
    onChanged?.();
  }

  async function deleteTask(taskId: string) {
    await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
    setPendingDeleteId(null);
    onChanged?.();
  }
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
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader
        title="Tasks"
        action={<SettingsAction from="tasks" />}
        titleAction={
          <button
            type="button"
            data-testid="tasks-filter"
            aria-label="Filter tasks"
            aria-expanded={filterOpen}
            className="page-header-action"
            onClick={() => setFilterOpen((current) => !current)}
          >
            <Icon name="list-filter" size={20} />
          </button>
        }
      />
      {filterOpen ? (
        <nav
          aria-label="Task views"
          className="column flex items-center gap-2 pb-2 text-ui-body"
        >
          <NavLink
            href="/tasks?view=projects"
            data-testid="tasks-view-projects"
            aria-current={tasksView === "projects" ? "page" : undefined}
            className={`flex min-h-tap items-center justify-center rounded-ui-lg px-3 ${
              tasksView === "projects"
                ? "bg-muted font-ui-strong text-foreground"
                : "text-muted-foreground"
            }`}
          >
            Projects
          </NavLink>
          <NavLink
            href="/tasks?view=all"
            data-testid="tasks-view-all"
            aria-current={tasksView === "all" ? "page" : undefined}
            className={`flex min-h-tap items-center justify-center rounded-ui-lg px-3 ${
              tasksView === "all"
                ? "bg-muted font-ui-strong text-foreground"
                : "text-muted-foreground"
            }`}
          >
            All
          </NavLink>
        </nav>
      ) : null}
      <ScrollArea>
        <div className="column flex flex-col pt-4 pb-8">
        {loading ? (
          <p data-testid="tasks-loading" className="py-6 text-ui-body text-muted-foreground">
            Loading tasks…
          </p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-6">
            <FormError data-testid="tasks-error">{error}</FormError>
            {onRetry ? (
              <button
                type="button"
                data-testid="tasks-retry"
                className="min-h-tap cursor-pointer text-ui-body"
                style={{ minHeight: 44 }}
                onClick={onRetry}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : (
          <div data-testid={tasksView === "all" ? "tasks-list" : "projects-list"}>
            <section data-testid="needs-you-section" className="mb-4">
              <SectionHeader
                icon={<Icon name="attention" size={16} className="text-needs" />}
              >
                Needs you
              </SectionHeader>
              {needsYouRows.length === 0 ? (
                <p
                  data-testid="needs-you-clear"
                  className="py-2 text-ui-body text-muted-foreground"
                >
                  All clear
                </p>
              ) : (
                <ul className="flex flex-col">
                  {needsYouRows.map((row) => (
                    <li key={`${row.kind}-${row.id}`}>
                      {row.taskId ? (
                        <TaskRowActions
                          href={row.actionHref}
                          testId="task-row"
                          taskId={row.taskId}
                          section="needs_you"
                          needsYouKind={row.needsYouKind}
                          onCancel={() => void cancelTask(row.taskId!)}
                          onDelete={() => setPendingDeleteId(row.taskId!)}
                        >
                          <StatusDot section="needs_you" needsYouKind={row.needsYouKind} />
                          <span className="min-w-0 flex-1 truncate text-ui-body leading-ui-body">
                            {row.shortTitle}
                          </span>
                          <RowChevron />
                        </TaskRowActions>
                      ) : (
                        <NavLink
                          href={row.actionHref}
                          data-testid="task-row"
                          data-task-id={row.id}
                          data-section="needs_you"
                          data-needs-you-kind={row.needsYouKind}
                          className="tap-row -mx-2 flex min-h-tap items-center gap-2 rounded-ui-lg px-2 py-2 hover:bg-pressed active:bg-pressed"
                        >
                          <StatusDot section="needs_you" needsYouKind={row.needsYouKind} />
                          <span className="min-w-0 flex-1 truncate text-ui-body leading-ui-body">
                            {row.shortTitle}
                          </span>
                          <RowChevron />
                        </NavLink>
                      )}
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
                      <TaskRow
                        key={task.id}
                        task={task}
                        section="stalled"
                        onCancel={(taskId) => void cancelTask(taskId)}
                        onDelete={setPendingDeleteId}
                      />
                    ))}
                  </ul>
                ) : null}
                {running.length > 0 ? (
                  <ul data-testid="running-list" className="flex flex-col">
                    {running.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        section="running"
                        onCancel={(taskId) => void cancelTask(taskId)}
                        onDelete={setPendingDeleteId}
                      />
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <div className="flex flex-col gap-4">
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
                        className="min-w-0 truncate text-ui-body text-muted-foreground"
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
                          onCancel={(taskId) => void cancelTask(taskId)}
                          onDelete={setPendingDeleteId}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
                {projectGroups.other.length > 0 ? (
                  <section data-testid="standalone-tasks">
                    <SectionHeader>Other</SectionHeader>
                    <ul data-testid="tasks-list" className="flex flex-col">
                      {projectGroups.other.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          section={task.listSection === "stalled" ? "stalled" : "running"}
                          onCancel={(taskId) => void cancelTask(taskId)}
                          onDelete={setPendingDeleteId}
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
              onCancel={(taskId) => void cancelTask(taskId)}
              onDelete={setPendingDeleteId}
            />
            <CollapseGroup
              label="Done"
              count={done.length}
              testId="closed-toggle"
              listTestId="done-tasks-list"
              tasks={done}
              section="done"
              onCancel={(taskId) => void cancelTask(taskId)}
              onDelete={setPendingDeleteId}
            />
          </div>
        )}
        </div>
      </ScrollArea>
      <Dialog
        open={Boolean(pendingDeleteId)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
      >
        <DialogBackdrop className="fixed inset-0 bg-foreground/35" />
        <DialogContent
          data-testid="task-delete-confirm"
          className="fixed inset-x-4 top-1/3 z-50 mx-auto flex w-full max-w-ui-page flex-col gap-4 rounded-ui-lg bg-background p-4 text-foreground shadow-lg"
        >
          <DialogTitle className="text-ui-section font-ui-strong">Delete this task?</DialogTitle>
          <p className="text-ui-body text-muted-foreground">
            It will disappear from your lists.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="task-delete-cancel"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-muted text-ui-body font-ui-strong"
              style={{ minHeight: 44 }}
              onClick={() => setPendingDeleteId(null)}
            >
              Keep
            </button>
            <button
              type="button"
              data-testid="task-delete-confirm-button"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-destructive text-ui-body font-ui-strong text-background"
              style={{ minHeight: 44 }}
              onClick={() => {
                if (pendingDeleteId) void deleteTask(pendingDeleteId);
              }}
            >
              Delete
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
