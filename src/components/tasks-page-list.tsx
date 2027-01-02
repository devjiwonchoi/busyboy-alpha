"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { FormError } from "@/components/form-error";
import { TaskListStatusIcon } from "@/components/task-list-status-icon";
import { TaskRowActions } from "@/components/task-row-actions";
import type { ProjectListItem, TaskListItem } from "@/components/tasks-list";
import { taskHref } from "@/lib/app-routes";
import {
  classifyListTask,
  type EnrichedListTask,
  type NeedsYouRow,
} from "@/lib/tasks-list-data";
import {
  compareTaskListState,
  isDoneListState,
  taskListState,
  type TaskListState,
} from "@/lib/task-list-state";
import {
  parseTaskListCollapse,
  taskListCollapseKey,
  type TaskListCollapseState,
} from "@/lib/task-list-collapse";
import { taskListGroup } from "@/lib/task-list-groups";
import type { TasksView } from "@/lib/tasks-view";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/icons";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader, SettingsAction } from "@/ui/shell";

const STATUS_FILTERS = [
  { id: "needs_you", label: "Needs you" },
  { id: "in_progress", label: "In progress" },
  { id: "ready_for_review", label: "Ready for review" },
  { id: "todo", label: "Todo" },
  { id: "done", label: "Done" },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]["id"];

type TasksPageItem = TaskListItem & {
  refNumber?: number | null;
  shortTitle?: string | null;
  repoFullName?: string | null;
  projectKind?: string | null;
  projectName?: string | null;
  projectRepoFullName?: string | null;
  prUrl?: string | null;
  prState?: string | null;
  steps?: string[] | null;
  stepProgress?: Array<{ status: string }> | null;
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

type ListedTask = EnrichedListTask & { listState: TaskListState };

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

function asListed(task: TasksPageItem, related: TasksPageItem[]): ListedTask {
  const enriched = asEnriched(task);
  return { ...enriched, listState: taskListState(enriched, related) };
}

const collapseListeners = new Set<() => void>();

function emitCollapse() {
  for (const listener of collapseListeners) listener();
}

function subscribeCollapse(listener: () => void) {
  collapseListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    collapseListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function collapseSnapshot(userId: string | null | undefined): string {
  try {
    return window.localStorage.getItem(taskListCollapseKey(userId)) ?? "";
  } catch {
    return "";
  }
}

function writeCollapse(userId: string | null | undefined, state: TaskListCollapseState) {
  try {
    window.localStorage.setItem(taskListCollapseKey(userId), JSON.stringify(state));
  } catch {
    // Ignore quota or private-mode failures; collapse still works for this visit.
  }
  emitCollapse();
}

function TaskRow({
  task,
  onCancel,
  onDelete,
}: {
  task: ListedTask;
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
      section={task.listState}
      listStatus={task.listState}
      needsYouKind={task.needsYouKind ?? undefined}
      title={task.shortTitle}
      onCancel={() => onCancel(task.id)}
      onDelete={() => onDelete(task.id)}
    >
      <TaskListStatusIcon state={task.listState} />
      <span className="grow row-text">
        <span className="t-body">{task.shortTitle}</span>
      </span>
    </TaskRowActions>
  );
}

export function TasksPageList({
  tasks,
  projects = [],
  needsYou: _needsYou = [],
  view: _view = "projects",
  userId = null,
  loading = false,
  error = null,
  onRetry,
  onChanged,
}: {
  tasks: TasksPageItem[];
  projects?: ProjectListItem[];
  needsYou?: NeedsYouRow[];
  view?: TasksView | string | null;
  userId?: string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onChanged?: () => void;
}) {
  void _view;
  void _needsYou;
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(null);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const collapseRaw = useSyncExternalStore(
    subscribeCollapse,
    () => collapseSnapshot(userId),
    () => "",
  );
  const collapse = parseTaskListCollapse(collapseRaw || null);

  function persist(next: TaskListCollapseState) {
    writeCollapse(userId, next);
  }

  async function cancelTask(taskId: string) {
    await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" });
    onChanged?.();
  }

  async function deleteTask(taskId: string) {
    await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
    setPendingDeleteId(null);
    onChanged?.();
  }

  const classified = useMemo(() => tasks.map((task) => asListed(task, tasks)), [tasks]);
  const listedProjects = useMemo(
    () => projects.map((project) => ({ id: project.id, name: project.name, kind: "project" })),
    [projects],
  );

  const repoGroups = useMemo(() => {
    const groups = new Map<string, { key: string; name: string }>();
    for (const task of classified) {
      const group = taskListGroup(task, listedProjects);
      if (group.key.startsWith("repo:")) groups.set(group.key, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [classified, listedProjects]);

  const sections = useMemo(() => {
    const grouped = new Map<string, { key: string; name: string; projectId: string | null }>();
    for (const project of projects) {
      grouped.set(project.id, { key: project.id, name: project.name, projectId: project.id });
    }
    for (const task of classified) {
      const group = taskListGroup(task, listedProjects);
      if (!grouped.has(group.key)) grouped.set(group.key, group);
    }
    const buckets = [
      ...projects.map((project) => grouped.get(project.id)!),
      ...[...grouped.values()]
        .filter((bucket) => bucket.key.startsWith("repo:"))
        .sort((a, b) => a.name.localeCompare(b.name)),
      { key: "none", name: "One-off tasks", projectId: null },
    ];
    return buckets
      .filter((bucket) => {
        if (!projectFilter) return true;
        return bucket.key === projectFilter;
      })
      .map((bucket) => {
        const rows = classified
          .filter((task) => {
            if (taskListGroup(task, listedProjects).key !== bucket.key) return false;
            if (!statusFilter) return true;
            if (statusFilter === "done") return isDoneListState(task.listState);
            return statusFilter === task.listState;
          })
          .sort(compareTaskListState);
        return {
          ...bucket,
          active: rows.filter((task) => !isDoneListState(task.listState)),
          done: rows.filter((task) => isDoneListState(task.listState)),
        };
      })
      .filter((bucket) => bucket.active.length + bucket.done.length > 0);
  }, [classified, listedProjects, projectFilter, projects, statusFilter]);

  const filterActive = Boolean(statusFilter || projectFilter);
  const filterSummary = [
    statusFilter ? STATUS_FILTERS.find((item) => item.id === statusFilter)?.label : null,
    projectFilter === "none"
      ? "One-off tasks"
      : projectFilter
        ? (projects.find((project) => project.id === projectFilter)?.name ??
          repoGroups.find((group) => group.key === projectFilter)?.name)
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const pendingDeleteTitle =
    (pendingDeleteId && classified.find((task) => task.id === pendingDeleteId)?.shortTitle) || null;

  function projectOpen(key: string) {
    return !collapse.collapsedProjects[key];
  }

  function doneOpen(key: string) {
    if (statusFilter === "done") return true;
    return Boolean(collapse.expandedDone[key]);
  }

  function toggleProject(key: string) {
    const next = {
      collapsedProjects: { ...collapse.collapsedProjects },
      expandedDone: { ...collapse.expandedDone },
    };
    if (next.collapsedProjects[key]) delete next.collapsedProjects[key];
    else next.collapsedProjects[key] = true;
    persist(next);
  }

  function toggleDone(key: string) {
    const next = {
      collapsedProjects: { ...collapse.collapsedProjects },
      expandedDone: { ...collapse.expandedDone },
    };
    if (next.expandedDone[key]) delete next.expandedDone[key];
    else next.expandedDone[key] = true;
    persist(next);
  }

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
          <div data-testid="tasks-list" className="sections stack-2">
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
                {sections.length === 0 ? (
                  <p className="t-body muted empty" data-testid="tasks-empty">
                    {classified.length === 0 ? "No tasks yet." : "No tasks match this filter."}
                  </p>
                ) : (
                  sections.map((section) => {
                    const open = projectOpen(section.key);
                    const showDone = doneOpen(section.key);
                    return (
                      <section
                        key={section.key}
                        className="task-group"
                        data-testid="project-section"
                        data-project-id={section.projectId ?? ""}
                        data-project-key={section.key}
                      >
                        <h2 className="project-heading">
                          <button
                            type="button"
                            className="project-toggle"
                            data-testid="project-toggle"
                            aria-expanded={open}
                            aria-controls={`project-${section.key}`}
                            onClick={() => toggleProject(section.key)}
                          >
                            <Icon name={open ? "caret-down" : "caret-right"} size={16} className="muted" />
                            <span
                              className="group-label"
                              data-section-header=""
                              data-testid="project-heading"
                            >
                              {section.name}
                            </span>
                          </button>
                        </h2>
                        <div id={`project-${section.key}`} hidden={!open}>
                          {section.active.map((task) => (
                            <TaskRow
                              key={task.id}
                              task={task}
                              onCancel={(taskId) => void cancelTask(taskId)}
                              onDelete={setPendingDeleteId}
                            />
                          ))}
                          {section.done.length > 0 ? (
                            <div className="task-done" data-testid="done-group" data-done-group={section.key}>
                              <h3 className="project-heading done-heading">
                                <button
                                  type="button"
                                  className="project-toggle done-toggle"
                                  data-testid="done-toggle"
                                  aria-expanded={showDone}
                                  aria-controls={`done-${section.key}`}
                                  onClick={() => toggleDone(section.key)}
                                >
                                  <Icon
                                    name={showDone ? "caret-down" : "caret-right"}
                                    size={16}
                                    className="muted"
                                  />
                                  <span>Done</span>
                                  <span className="task-count muted num">{section.done.length}</span>
                                </button>
                              </h3>
                              <div id={`done-${section.key}`} hidden={!showDone}>
                                {section.done.map((task) => (
                                  <TaskRow
                                    key={task.id}
                                    task={task}
                                    onCancel={(taskId) => void cancelTask(taskId)}
                                    onDelete={setPendingDeleteId}
                                  />
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </section>
                    );
                  })
                )}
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
                {repoGroups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    data-testid="tasks-filter-project"
                    data-project-id={group.key}
                    className="chip"
                    aria-pressed={projectFilter === group.key}
                    onClick={() => setProjectFilter(group.key)}
                  >
                    {group.name}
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
