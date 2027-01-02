"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { FormError } from "@/components/form-error";
import { NavLink } from "@/components/nav-link";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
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
import { Icon } from "@/components/icons";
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

type RowSection = "needs_you" | "stalled" | "running" | "queued" | "done" | "failed" | "canceled";

function sectionIcon(section: RowSection): StatusIconKind {
  if (section === "failed") return "failed";
  if (section === "needs_you" || section === "stalled") return "stalled";
  if (section === "running") return "running";
  if (section === "done") return "done";
  return "pending";
}

function StatusDot({ section }: { section: RowSection }) {
  return (
    <span data-testid={`task-dot-${section}`} className="inline-flex">
      <StatusIcon kind={sectionIcon(section)} />
    </span>
  );
}

function GroupHeading({
  label,
  icon,
  testId,
}: {
  label: string;
  icon: StatusIconKind;
  testId: string;
}) {
  return (
    <h2 className="group-label" data-testid={testId} data-section-header="">
      <StatusIcon kind={icon} size={16} />
      <span>{label}</span>
    </h2>
  );
}

function ProjectMeta({ name }: { name?: string | null }) {
  if (!name) return null;
  return (
    <span data-testid="task-project-name" className="t-meta muted">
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
  section: RowSection;
  projectName?: string | null;
  onCancel: (taskId: string) => void;
  onDelete: (taskId: string) => void;
}) {
  const href = task.actionHref || taskHref(task);
  return (
    <TaskRowActions
      href={href}
      testId="task-row"
      taskId={task.id}
      status={task.status}
      section={section}
      needsYouKind={task.needsYouKind ?? undefined}
      title={task.shortTitle}
      onCancel={() => onCancel(task.id)}
      onDelete={() => onDelete(task.id)}
    >
      <StatusDot section={section} />
      <span className="grow row-text">
        <span className="t-body">{task.shortTitle}</span>
        <ProjectMeta name={projectName} />
      </span>
    </TaskRowActions>
  );
}

function TaskGroup({
  label,
  icon,
  count,
  listTestId,
  headingTestId,
  sectionTestId,
  tasks,
  section,
  projectName,
  onCancel,
  onDelete,
}: {
  label: string;
  icon: StatusIconKind;
  count: number;
  listTestId: string;
  headingTestId: string;
  sectionTestId: string;
  tasks: EnrichedListTask[];
  section: RowSection;
  projectName: (task: EnrichedListTask) => string | null;
  onCancel: (taskId: string) => void;
  onDelete: (taskId: string) => void;
}) {
  if (count === 0) return null;
  return (
    <section className="task-group" data-testid={sectionTestId}>
      <GroupHeading label={label} icon={icon} testId={headingTestId} />
      <div data-testid={listTestId}>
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
      </div>
    </section>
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
  const pendingDeleteTitle =
    (pendingDeleteId &&
      (classified.find((task) => task.id === pendingDeleteId)?.shortTitle ||
        needsYouRows.find((row) => row.taskId === pendingDeleteId)?.shortTitle)) ||
    null;

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader
        title="Tasks"
        action={<SettingsAction />}
        titleAction={
          <button
            type="button"
            data-testid="tasks-filter"
            aria-label={filterActive ? `Filter tasks · ${filterSummary}` : "Filter tasks"}
            title={filterActive ? `Filter · ${filterSummary}` : "Filter tasks"}
            aria-expanded={filterOpen}
            aria-pressed={filterActive}
            className={`icon-btn${filterActive ? " is-active" : ""}`}
            onClick={() => setFilterOpen(true)}
          >
            <Icon name="filter" size={20} />
          </button>
        }
      />
      <ScrollArea>
        <div className="column page-pad">
          <div data-testid="tasks-list" className="sections stack-4">
            {loading ? (
              <p data-testid="tasks-loading" className="t-body muted">
                Loading tasks…
              </p>
            ) : error ? (
              <div className="stack">
                <FormError data-testid="tasks-error">{error}</FormError>
                {onRetry ? (
                  <button
                    type="button"
                    data-testid="tasks-retry"
                    className="btn btn-secondary"
                    onClick={onRetry}
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                {filterActive ? (
                  <p className="t-meta muted" data-testid="tasks-filter-summary">
                    Filtered by {filterSummary}
                  </p>
                ) : null}
                {showNeedsYou ? (
                  <section data-testid="needs-you-section" className="task-group">
                    <GroupHeading label="Needs you" icon="stalled" testId="needs-you-heading" />
                    {visibleNeedsYou.length === 0 ? (
                      <p data-testid="needs-you-clear" className="t-body muted">
                        All clear
                      </p>
                    ) : (
                      visibleNeedsYou.map((row) =>
                        row.taskId ? (
                          <TaskRowActions
                            key={`${row.kind}-${row.id}`}
                            href={row.actionHref}
                            testId="task-row"
                            taskId={row.taskId}
                            section="needs_you"
                            needsYouKind={row.needsYouKind}
                            title={row.shortTitle}
                            onCancel={() => void cancelTask(row.taskId!)}
                            onDelete={() => setPendingDeleteId(row.taskId!)}
                          >
                            <StatusDot section="needs_you" />
                            <span className="grow row-text">
                              <span className="t-body">{row.shortTitle}</span>
                              <ProjectMeta name={projectName(row.projectId)} />
                            </span>
                          </TaskRowActions>
                        ) : (
                          <div key={`${row.kind}-${row.id}`} className="task-item">
                            <NavLink
                              href={row.actionHref}
                              data-testid="task-row"
                              data-task-id={row.id}
                              data-section="needs_you"
                              data-needs-you-kind={row.needsYouKind}
                              className="task-row"
                            >
                              <StatusDot section="needs_you" />
                              <span className="grow row-text">
                                <span className="t-body">{row.shortTitle}</span>
                                <ProjectMeta name={projectName(row.projectId)} />
                              </span>
                            </NavLink>
                          </div>
                        ),
                      )
                    )}
                  </section>
                ) : null}

                {stalled.length > 0 || running.length > 0 ? (
                  <section data-testid="in-progress-section" className="task-group">
                    <GroupHeading
                      label="In progress"
                      icon="running"
                      testId="in-progress-heading"
                    />
                    {stalled.length > 0 ? (
                      <div data-testid="stalled-list">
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
                      </div>
                    ) : null}
                    {running.length > 0 ? (
                      <div data-testid="running-list">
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
                      </div>
                    ) : null}
                  </section>
                ) : null}

                <TaskGroup
                  label="Queued"
                  icon="pending"
                  count={queued.length}
                  listTestId="queued-tasks-list"
                  headingTestId="queued-heading"
                  sectionTestId="queued-section"
                  tasks={queued}
                  section="queued"
                  projectName={(task) => projectName(task.projectId)}
                  onCancel={(taskId) => void cancelTask(taskId)}
                  onDelete={setPendingDeleteId}
                />
                <TaskGroup
                  label="Done"
                  icon="done"
                  count={done.length}
                  listTestId="done-tasks-list"
                  headingTestId="done-heading"
                  sectionTestId="done-section"
                  tasks={done}
                  section="done"
                  projectName={(task) => projectName(task.projectId)}
                  onCancel={(taskId) => void cancelTask(taskId)}
                  onDelete={setPendingDeleteId}
                />
                {failed.length > 0 ? (
                  <section data-testid="failed-section" className="task-group">
                    <GroupHeading label="Failed" icon="failed" testId="failed-heading" />
                    <div data-testid="failed-tasks-list">
                      {failed.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          section="failed"
                          projectName={projectName(task.projectId)}
                          onCancel={(taskId) => void cancelTask(taskId)}
                          onDelete={setPendingDeleteId}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}
                <TaskGroup
                  label="Canceled"
                  icon="pending"
                  count={canceled.length}
                  listTestId="canceled-tasks-list"
                  headingTestId="canceled-heading"
                  sectionTestId="canceled-section"
                  tasks={canceled}
                  section="canceled"
                  projectName={(task) => projectName(task.projectId)}
                  onCancel={(taskId) => void cancelTask(taskId)}
                  onDelete={setPendingDeleteId}
                />
              </>
            )}
          </div>
        </div>
      </ScrollArea>
      <Dialog open={filterOpen} onOpenChange={setFilterOpen}>
        <DialogBackdrop className="scrim" />
        <DialogContent data-testid="tasks-filter-dialog" className="sheet-layer">
          <div className="sheet">
            <div className="sheet-head">
              <DialogTitle className="t-section">Filter tasks</DialogTitle>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close filter"
                onClick={() => setFilterOpen(false)}
              >
                <Icon name="x" size={20} />
              </button>
            </div>
            <div className="stack stack-2">
              <p className="t-body strong">Status</p>
              <div className="filter-chips">
                <button
                  type="button"
                  data-testid="tasks-filter-status-all"
                  className="chip"
                  aria-pressed={!statusFilter}
                  onClick={() => setStatusFilter(null)}
                >
                  All
                </button>
                {STATUS_FILTERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`tasks-filter-status-${item.id}`}
                    className="chip"
                    aria-pressed={statusFilter === item.id}
                    onClick={() => setStatusFilter(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="stack stack-2">
              <p className="t-body strong">Project</p>
              <div className="filter-chips">
                <button
                  type="button"
                  data-testid="tasks-filter-project-all"
                  className="chip"
                  aria-pressed={!projectFilter}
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
                    className="chip"
                    aria-pressed={projectFilter === project.id}
                    onClick={() => setProjectFilter(project.id)}
                  >
                    {project.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="btn-pair">
              <button
                type="button"
                data-testid="tasks-filter-clear"
                className="btn btn-secondary"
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
                className="btn btn-neutral"
                onClick={() => setFilterOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(pendingDeleteId)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
      >
        <DialogBackdrop className="scrim" />
        <DialogContent data-testid="task-delete-confirm" className="dialog-layer">
          <div className="dialog">
            <DialogTitle className="t-section">Delete this task?</DialogTitle>
            <p className="t-body muted">
              {pendingDeleteTitle
                ? `“${pendingDeleteTitle}” will disappear from your lists.`
                : "It will disappear from your lists."}
            </p>
            <div className="btn-pair">
              <button
                type="button"
                data-testid="task-delete-cancel"
                className="btn btn-secondary"
                onClick={() => setPendingDeleteId(null)}
              >
                Keep
              </button>
              <button
                type="button"
                data-testid="task-delete-confirm-button"
                className="btn btn-danger"
                onClick={() => {
                  if (pendingDeleteId) void deleteTask(pendingDeleteId);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
