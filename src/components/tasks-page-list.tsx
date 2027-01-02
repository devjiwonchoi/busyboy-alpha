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
import { normalizeStatus } from "@/lib/task-model";
import type { TasksView } from "@/lib/tasks-view";
import { useMemo, useState } from "react";
import { SectionHeader } from "@/ui/layout";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader, SettingsAction } from "@/ui/shell";

const STATUS_FILTERS = [
  { id: "needs_you", label: "Needs you" },
  { id: "in_progress", label: "In progress" },
  { id: "queued", label: "Queued" },
  { id: "done", label: "Done" },
  { id: "failed", label: "Failed" },
  { id: "canceled", label: "Canceled" },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]["id"];

function groupForTask(task: EnrichedListTask): StatusFilter {
  const status = normalizeStatus(task.status);
  if (status === "failed") return "failed";
  if (status === "canceled") return "canceled";
  if (status === "done" || task.listSection === "done") return "done";
  if (task.listSection === "needs_you") return "needs_you";
  if (task.listSection === "queued") return "queued";
  return "in_progress";
}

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

function ProjectMeta({ name }: { name?: string | null }) {
  if (!name) return null;
  return (
    <span
      data-testid="task-project-name"
      className="block truncate text-ui-meta leading-ui-meta text-muted-foreground"
    >
      {name}
    </span>
  );
}

function TaskRow({
  task,
  section,
  projectName,
  onCancel,
  onDelete,
}: {
  task: EnrichedListTask;
  section: "needs_you" | "stalled" | "running" | "queued" | "done";
  projectName?: string | null;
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
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui-body leading-ui-body">{task.shortTitle}</span>
          <ProjectMeta name={projectName} />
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
  headingTestId,
  tasks,
  section,
  projectName,
  onCancel,
  onDelete,
}: {
  label: string;
  count: number;
  testId: string;
  listTestId: string;
  headingTestId: string;
  tasks: EnrichedListTask[];
  section: "queued" | "done";
  projectName: (task: EnrichedListTask) => string | null;
  onCancel: (taskId: string) => void;
  onDelete: (taskId: string) => void;
}) {
  const [open, setOpen] = useState(true);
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
        <span data-testid={headingTestId} className="inline-flex items-center gap-ui-1">
          <StatusIcon kind={section === "done" ? "done" : "pending"} size={16} />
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
              projectName={projectName(task)}
              onCancel={onCancel}
              onDelete={onDelete}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function TasksPageList({
  tasks,
  projects = [],
  needsYou = [],
  view: _view = "projects",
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
  void _view;
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(null);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);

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
  const projectNameById = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );
  const projectName = (projectId?: string | null) =>
    projectId ? (projectNameById.get(projectId) ?? null) : null;

  const matchesProject = (projectId?: string | null) =>
    !projectFilter || projectId === projectFilter;
  const matchesStatus = (group: StatusFilter) => !statusFilter || statusFilter === group;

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

  const visibleNeedsYou = needsYouRows.filter((row) => {
    if (!matchesProject(row.projectId)) return false;
    const task = row.taskId ? classified.find((item) => item.id === row.taskId) : null;
    if (task && (groupForTask(task) === "failed" || groupForTask(task) === "canceled")) {
      return false;
    }
    if (!statusFilter) return true;
    if (statusFilter === "needs_you") return true;
    return task ? groupForTask(task) === statusFilter : false;
  });

  const stalled = classified.filter(
    (task) =>
      task.listSection === "stalled" &&
      !needsYouTaskIds.has(task.id) &&
      groupForTask(task) === "in_progress" &&
      matchesProject(task.projectId) &&
      matchesStatus("in_progress"),
  );
  const running = classified.filter(
    (task) =>
      task.listSection === "running" &&
      !needsYouTaskIds.has(task.id) &&
      groupForTask(task) === "in_progress" &&
      matchesProject(task.projectId) &&
      matchesStatus("in_progress"),
  );
  const queued = classified.filter(
    (task) =>
      groupForTask(task) === "queued" &&
      matchesProject(task.projectId) &&
      matchesStatus("queued"),
  );
  const done = classified.filter(
    (task) =>
      groupForTask(task) === "done" &&
      matchesProject(task.projectId) &&
      matchesStatus("done"),
  );
  const failed = classified.filter(
    (task) =>
      groupForTask(task) === "failed" &&
      matchesProject(task.projectId) &&
      matchesStatus("failed"),
  );
  const canceled = classified.filter(
    (task) =>
      groupForTask(task) === "canceled" &&
      matchesProject(task.projectId) &&
      matchesStatus("canceled"),
  );

  const showNeedsYou = matchesStatus("needs_you") || visibleNeedsYou.length > 0;
  const filterActive = Boolean(statusFilter || projectFilter);
  const filterSummary = [
    statusFilter ? STATUS_FILTERS.find((item) => item.id === statusFilter)?.label : null,
    projectFilter ? projectNameById.get(projectFilter) : null,
  ]
    .filter(Boolean)
    .join(" · ");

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
            aria-label={filterActive ? `Filter tasks · ${filterSummary}` : "Filter tasks"}
            title={filterActive ? `Filter · ${filterSummary}` : "Filter tasks"}
            aria-expanded={filterOpen}
            aria-pressed={filterActive}
            className="page-header-action"
            onClick={() => setFilterOpen(true)}
          >
            <Icon name="list-filter" size={20} />
          </button>
        }
      />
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
            <div data-testid="tasks-list">
              {showNeedsYou ? (
                <section data-testid="needs-you-section" className="mb-4">
                  <SectionHeader
                    testId="needs-you-heading"
                    icon={<Icon name="attention" size={16} className="text-needs" />}
                  >
                    Needs you
                  </SectionHeader>
                  {visibleNeedsYou.length === 0 ? (
                    <p
                      data-testid="needs-you-clear"
                      className="py-2 text-ui-body text-muted-foreground"
                    >
                      All clear
                    </p>
                  ) : (
                    <ul className="flex flex-col">
                      {visibleNeedsYou.map((row) => (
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
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-ui-body leading-ui-body">
                                  {row.shortTitle}
                                </span>
                                <ProjectMeta name={projectName(row.projectId)} />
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
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-ui-body leading-ui-body">
                                  {row.shortTitle}
                                </span>
                                <ProjectMeta name={projectName(row.projectId)} />
                              </span>
                              <RowChevron />
                            </NavLink>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : null}

              {stalled.length > 0 || running.length > 0 ? (
                <section data-testid="in-progress-section" className="mb-4">
                  <SectionHeader
                    testId="in-progress-heading"
                    icon={<StatusIcon kind="running" size={16} />}
                  >
                    Running
                  </SectionHeader>
                  {stalled.length > 0 ? (
                    <ul data-testid="stalled-list" className="mb-3 flex flex-col">
                      {stalled.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          section="stalled"
                          projectName={projectName(task.projectId)}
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
                          projectName={projectName(task.projectId)}
                          onCancel={(taskId) => void cancelTask(taskId)}
                          onDelete={setPendingDeleteId}
                        />
                      ))}
                    </ul>
                  ) : null}
                </section>
              ) : null}

              {failed.length > 0 ? (
                <section data-testid="failed-section" className="mb-4">
                  <SectionHeader
                    testId="failed-heading"
                    icon={<StatusIcon kind="failed" size={16} />}
                  >
                    Failed
                  </SectionHeader>
                  <ul data-testid="failed-tasks-list" className="flex flex-col">
                    {failed.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        section="needs_you"
                        projectName={projectName(task.projectId)}
                        onCancel={(taskId) => void cancelTask(taskId)}
                        onDelete={setPendingDeleteId}
                      />
                    ))}
                  </ul>
                </section>
              ) : null}

              <CollapseGroup
                label="Queued"
                count={queued.length}
                testId="queued-toggle"
                listTestId="queued-tasks-list"
                headingTestId="queued-heading"
                tasks={queued}
                section="queued"
                projectName={(task) => projectName(task.projectId)}
                onCancel={(taskId) => void cancelTask(taskId)}
                onDelete={setPendingDeleteId}
              />
              <CollapseGroup
                label="Done"
                count={done.length}
                testId="closed-toggle"
                listTestId="done-tasks-list"
                headingTestId="done-heading"
                tasks={done}
                section="done"
                projectName={(task) => projectName(task.projectId)}
                onCancel={(taskId) => void cancelTask(taskId)}
                onDelete={setPendingDeleteId}
              />
              <CollapseGroup
                label="Canceled"
                count={canceled.length}
                testId="canceled-toggle"
                listTestId="canceled-tasks-list"
                headingTestId="canceled-heading"
                tasks={canceled}
                section="queued"
                projectName={(task) => projectName(task.projectId)}
                onCancel={(taskId) => void cancelTask(taskId)}
                onDelete={setPendingDeleteId}
              />
            </div>
          )}
        </div>
      </ScrollArea>
      <Dialog open={filterOpen} onOpenChange={setFilterOpen}>
        <DialogBackdrop className="fixed inset-0 bg-foreground/35" />
        <DialogContent
          data-testid="tasks-filter-dialog"
          className="fixed inset-x-4 top-1/4 z-50 mx-auto flex w-full max-w-ui-page flex-col gap-4 rounded-ui-lg bg-background p-4 text-foreground shadow-lg"
        >
          <DialogTitle className="text-ui-section font-ui-strong">Filter tasks</DialogTitle>
          <div className="flex flex-col gap-2">
            <p className="text-ui-body font-ui-strong text-foreground">Status</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="tasks-filter-status-all"
                className={`min-h-tap rounded-ui-lg px-3 text-ui-body ${
                  statusFilter ? "bg-muted text-foreground" : "bg-foreground text-background"
                }`}
                style={{ minHeight: 44 }}
                onClick={() => setStatusFilter(null)}
              >
                All
              </button>
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`tasks-filter-status-${item.id}`}
                  className={`min-h-tap rounded-ui-lg px-3 text-ui-body ${
                    statusFilter === item.id
                      ? "bg-foreground text-background"
                      : "bg-muted text-foreground"
                  }`}
                  style={{ minHeight: 44 }}
                  onClick={() => setStatusFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-ui-body font-ui-strong text-foreground">Project</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="tasks-filter-project-all"
                className={`min-h-tap rounded-ui-lg px-3 text-ui-body ${
                  projectFilter ? "bg-muted text-foreground" : "bg-foreground text-background"
                }`}
                style={{ minHeight: 44 }}
                onClick={() => setProjectFilter(null)}
              >
                All
              </button>
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  data-testid="tasks-filter-project"
                  data-project-id={project.id}
                  className={`min-h-tap rounded-ui-lg px-3 text-ui-body ${
                    projectFilter === project.id
                      ? "bg-foreground text-background"
                      : "bg-muted text-foreground"
                  }`}
                  style={{ minHeight: 44 }}
                  onClick={() => setProjectFilter(project.id)}
                >
                  {project.name}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="tasks-filter-clear"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-muted text-ui-body font-ui-strong"
              style={{ minHeight: 44 }}
              onClick={() => {
                setStatusFilter(null);
                setProjectFilter(null);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              data-testid="tasks-filter-done"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-foreground text-ui-body font-ui-strong text-background"
              style={{ minHeight: 44 }}
              onClick={() => setFilterOpen(false)}
            >
              Done
            </button>
          </div>
        </DialogContent>
      </Dialog>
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
