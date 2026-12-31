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

export type TaskListItem = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  priority: string;
  parentTaskId?: string | null;
  createdAt?: string | Date | null;
};

export function TasksList({
  tasks,
  loading = false,
  error = null,
  showClosed,
  onBack,
  onOpen,
  onToggleClosed,
  onRetry,
}: {
  tasks: TaskListItem[];
  loading?: boolean;
  error?: string | null;
  showClosed: boolean;
  onBack: () => void;
  onOpen: (taskId: string) => void;
  onToggleClosed: () => void;
  onRetry?: () => void;
}) {
  const closedCount = tasks.filter((task) => isClosedStatus(normalizeStatus(task.status))).length;
  const rows = sortTasks(visibleListTasks(tasks, showClosed));

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-zinc-50 text-[var(--ui-foreground)] dark:bg-black"
    >
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-black/8 px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 dark:border-white/10">
        <button
          type="button"
          data-testid="tasks-back"
          className="min-h-11 justify-self-start px-2 text-left text-[var(--ui-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ Chat
        </button>
        <h1 className="text-center font-medium">Tasks</h1>
        <span />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {loading ? (
          <p
            data-testid="tasks-loading"
            className="px-1 py-6 text-sm text-zinc-500"
          >
            Loading tasks…
          </p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 px-1 py-6">
            <FormError data-testid="tasks-error">{error}</FormError>
            {onRetry ? (
              <button
                type="button"
                data-testid="tasks-retry"
                className="min-h-11 text-sm text-[var(--ui-foreground)]"
                style={{ minHeight: 44 }}
                onClick={onRetry}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-1 py-6 text-sm text-zinc-500">No tasks yet.</p>
        ) : (
          <ul
            data-testid="tasks-list"
            className="overflow-hidden rounded-2xl border border-black/8 bg-white divide-y divide-black/6 dark:border-white/10 dark:bg-zinc-900/80 dark:divide-white/8"
          >
            {rows.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  data-testid="task-row"
                  data-task-id={task.id}
                  className="flex min-h-[52px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-black/[0.025] active:bg-black/[0.05] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.08]"
                  style={{ minHeight: 52 }}
                  onClick={() => onOpen(task.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{taskTitle(task)}</span>
                  <StatusPill status={task.status} />
                  <span
                    aria-hidden
                    data-testid="task-row-chevron"
                    className="shrink-0 text-base leading-none text-zinc-500"
                  >
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {closedCount > 0 ? (
        <button
          type="button"
          data-testid="closed-toggle"
          className="min-h-11 shrink-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-left text-sm text-zinc-500"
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
