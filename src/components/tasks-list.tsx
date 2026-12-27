"use client";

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
  showClosed,
  onBack,
  onOpen,
  onToggleClosed,
}: {
  tasks: TaskListItem[];
  showClosed: boolean;
  onBack: () => void;
  onOpen: (taskId: string) => void;
  onToggleClosed: () => void;
}) {
  const closedCount = tasks.filter((task) => isClosedStatus(normalizeStatus(task.status))).length;
  const rows = sortTasks(visibleListTasks(tasks, showClosed));

  return (
    <div
      data-testid="tasks-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)]"
    >
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button
          type="button"
          data-testid="tasks-back"
          className="min-h-11 justify-self-start px-2 text-left text-[var(--ui-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ 대화
        </button>
        <h1 className="text-center font-medium">Tasks</h1>
        <span />
      </header>

      <ul data-testid="tasks-list" className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((task) => (
          <li key={task.id}>
            <button
              type="button"
              data-testid="task-row"
              data-task-id={task.id}
              className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(task.id)}
            >
              <span className="min-w-0 flex-1 truncate">{taskTitle(task)}</span>
              <StatusPill status={task.status} />
            </button>
          </li>
        ))}
      </ul>

      {closedCount > 0 ? (
        <button
          type="button"
          data-testid="closed-toggle"
          className="min-h-11 shrink-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-left text-sm text-[var(--ui-muted-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onToggleClosed}
        >
          {showClosed ? "완료·취소 숨기기" : `완료·취소 ${closedCount}건 보기`}
        </button>
      ) : (
        <div className="h-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0" />
      )}
    </div>
  );
}
