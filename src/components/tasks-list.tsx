"use client";

import { FormError } from "@/components/form-error";
import { StatusPill } from "@/components/status-pill";
import {
  isClosedStatus,
  normalizeStatus,
  sortTasks,
  taskTitle,
  visibleListTasks,
} from "@/lib/task-model";
import { useMemo, useState } from "react";
import { PageHeader, SettingsAction } from "@/ui/shell";

export type TaskListItem = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  priority: string;
  parentTaskId?: string | null;
  projectId?: string | null;
  createdAt?: string | Date | null;
};

export type ProjectMilestoneItem = {
  id: string;
  title: string;
  status: string;
  completed?: number;
  total?: number;
};

export type ProjectListItem = {
  id: string;
  name: string;
  summary: string;
  status: string;
  nextStep?: string | null;
  milestoneCompleted?: number;
  milestoneTotal?: number;
  currentMilestone?: string | null;
  milestones?: ProjectMilestoneItem[];
  agentName?: string;
  memoryCount?: number;
  workingCount?: number;
  counts?: { done: number; total: number; needsYou: number };
};

export type NeedsYouItem = {
  id: string;
  kind: "plan" | "task";
  title: string;
  subtitle: string;
  projectId?: string | null;
  taskId?: string | null;
};

function MilestoneBar({
  completed,
  total,
}: {
  completed: number;
  total: number;
}) {
  const segments = Math.max(total, 1);
  return (
    <span className="flex h-1 gap-1" aria-hidden>
      {Array.from({ length: segments }, (_, index) => (
        <span
          key={index}
          className={`h-1 flex-1 rounded-ui-lg ${
            index < completed ? "bg-[var(--ui-primary)]" : "bg-[var(--ui-border)]"
          }`}
        />
      ))}
    </span>
  );
}

function AgentAvatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-icon-lg w-icon-lg shrink-0 items-center justify-center rounded-ui-lg bg-[var(--ui-muted)] text-ui-body font-ui-strong text-[var(--ui-foreground)]"
    >
      {name.trim().charAt(0).toUpperCase() || "A"}
    </span>
  );
}

export function TasksList({
  tasks,
  projects = [],
  needsYou = [],
  loading = false,
  error = null,
  showClosed,
  onOpen,
  onOpenProject,
  onOpenNeedsYou,
  onToggleClosed,
  onRetry,
}: {
  tasks: TaskListItem[];
  projects?: ProjectListItem[];
  needsYou?: NeedsYouItem[];
  stats?: { activeProjects: number; working: number; needsYou: number };
  loading?: boolean;
  error?: string | null;
  showClosed: boolean;
  onOpen: (taskId: string) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenNeedsYou?: (item: NeedsYouItem) => void;
  onToggleClosed: () => void;
  onRetry?: () => void;
}) {
  const [query, setQuery] = useState("");
  const listedProjectIds = new Set(projects.map((project) => project.id));
  const standaloneTasks = tasks.filter(
    (task) => !task.projectId || !listedProjectIds.has(task.projectId),
  );
  const closedCount = standaloneTasks.filter((task) =>
    isClosedStatus(normalizeStatus(task.status)),
  ).length;
  const needle = query.trim().toLowerCase();
  const visibleProjects = useMemo(
    () =>
      needle
        ? projects.filter((project) => project.name.toLowerCase().includes(needle))
        : projects,
    [needle, projects],
  );
  const rows = sortTasks(visibleListTasks(standaloneTasks, showClosed)).filter((task) =>
    needle ? taskTitle(task).toLowerCase().includes(needle) : true,
  );
  const needsYouCards = needle
    ? needsYou.filter((item) => item.title.toLowerCase().includes(needle))
    : needsYou;

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <PageHeader title="Tasks" action={<SettingsAction />} />
      <div className="flex shrink-0 items-center justify-end gap-2 px-4 pt-2 pb-2">
        <label className="sr-only" htmlFor="projects-search">
          Search projects
        </label>
        <input
          id="projects-search"
          data-testid="projects-search"
          className="min-h-tap w-full rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] px-3 text-ui-body"
          style={{ minHeight: 44 }}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {loading ? (
          <p
            data-testid="tasks-loading"
            className="px-1 py-6 text-ui-body text-[var(--ui-muted-foreground)]"
          >
            Loading projects…
          </p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 px-1 py-6">
            <FormError data-testid="tasks-error">{error}</FormError>
            {onRetry ? (
              <button
                type="button"
                data-testid="tasks-retry"
                className="min-h-tap text-ui-body text-[var(--ui-foreground)]"
                style={{ minHeight: 44 }}
                onClick={onRetry}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : rows.length === 0 &&
          visibleProjects.length === 0 &&
          needsYouCards.length === 0 ? (
          <p className="px-1 py-6 text-ui-body text-[var(--ui-muted-foreground)]">
            {closedCount > 0 && !showClosed
              ? "No open projects or tasks."
              : "No projects yet."}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {needsYouCards.map((item) => (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                data-testid="needs-you-row"
                className="flex min-h-[52px] w-full items-center gap-3 rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-muted)] px-4 py-3 text-left"
                style={{ minHeight: 52 }}
                onClick={() => onOpenNeedsYou?.(item)}
              >
                <span className="h-2 w-2 shrink-0 rounded-ui-lg bg-[var(--ui-destructive)]" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[15px]">{item.title}</span>
                <span aria-hidden className="text-[var(--ui-muted-foreground)]">
                  ›
                </span>
              </button>
            ))}

            {visibleProjects.length > 0 ? (
              <ul data-testid="projects-list" className="flex flex-col gap-3">
                {visibleProjects.map((project) => {
                  const needsAttention = (project.counts?.needsYou ?? 0) > 0;
                  const status =
                    project.nextStep?.trim() ||
                    project.summary ||
                    "Waiting for a confirmed roadmap.";
                  return (
                    <li key={project.id}>
                      <button
                        type="button"
                        data-testid="project-row"
                        data-project-id={project.id}
                        className="flex w-full flex-col gap-2 rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] px-4 py-3 text-left"
                        onClick={() => onOpenProject?.(project.id)}
                      >
                        <span className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate text-[15px] font-ui-strong">
                            {project.name}
                          </span>
                          <AgentAvatar name={project.agentName ?? "A"} />
                        </span>
                        <MilestoneBar
                          completed={project.milestoneCompleted ?? 0}
                          total={project.milestoneTotal ?? 0}
                        />
                        {(project.milestones ?? []).length > 0 ? (
                          <ul
                            data-testid="project-row-milestones"
                            className="flex flex-col gap-1"
                          >
                            {(project.milestones ?? []).map((milestone) => (
                              <li
                                key={milestone.id}
                                data-testid="project-row-milestone"
                                className="flex items-center justify-between gap-3 text-ui-body text-[var(--ui-muted-foreground)]"
                              >
                                <span className="min-w-0 truncate">{milestone.title}</span>
                                <StatusPill status={milestone.status} />
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <span
                          data-testid="project-row-summary"
                          className={`truncate text-ui-body ${
                            needsAttention ? "text-[var(--ui-destructive)]" : "text-[var(--ui-muted-foreground)]"
                          }`}
                        >
                          {status}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {rows.length > 0 ? (
              <ul
                data-testid="tasks-list"
                className="overflow-hidden rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] divide-y divide-[var(--ui-border)]"
              >
                {rows.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      data-testid="task-row"
                      data-task-id={task.id}
                      className="flex min-h-[52px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-[var(--ui-muted)] active:bg-[var(--ui-border)]"
                      style={{ minHeight: 52 }}
                      onClick={() => onOpen(task.id)}
                    >
                      <span
                        aria-hidden
                        className="h-icon-sm w-icon-sm shrink-0 rounded-ui-lg border border-[var(--ui-border)]"
                      />
                      <span className="min-w-0 flex-1 truncate text-[15px]">{taskTitle(task)}</span>
                      <StatusPill status={task.status} />
                      <span
                        aria-hidden
                        data-testid="task-row-chevron"
                        className="shrink-0 text-ui-body leading-none text-[var(--ui-muted-foreground)]"
                      >
                        ›
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>

      {closedCount > 0 ? (
        <button
          type="button"
          data-testid="closed-toggle"
          className="min-h-tap shrink-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-left text-ui-body text-[var(--ui-muted-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onToggleClosed}
        >
          {showClosed
            ? "Hide done and canceled"
            : `Show ${closedCount} done and canceled`}
        </button>
      ) : (
        <div className="h-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0" />
      )}
    </div>
  );
}
