"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { StatusPill } from "@/components/status-pill";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  normalizePriority,
  normalizeStatus,
  taskTitle,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/task-model";
import { formatTaskUsage } from "@/lib/usage-format";

export type TaskDetailModel = {
  id: string;
  refNumber: number;
  intention: string;
  endState: string;
  status: string;
  priority: string;
  steps: string[];
  currentStep: number;
  result?: string | null;
  parentTaskId?: string | null;
  tokensUsed?: number;
  costUsd?: number;
};

export function TaskDetail({
  task,
  parent,
  childTasks,
  copied,
  onBack,
  onOpen,
  onReference,
  onStatus,
  onPriority,
}: {
  task: TaskDetailModel;
  parent: TaskDetailModel | null;
  childTasks: TaskDetailModel[];
  copied: boolean;
  onBack: () => void;
  onOpen: (taskId: string) => void;
  onReference: () => void;
  onStatus: (status: TaskStatus) => void;
  onPriority: (priority: TaskPriority) => void;
}) {
  const status = normalizeStatus(task.status);
  const priority = normalizePriority(task.priority);

  return (
    <div
      data-testid="task-detail"
      data-task-id={task.id}
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button
          type="button"
          data-testid="detail-back"
          className="min-h-11 px-2 text-left"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ Tasks
        </button>
        <button
          type="button"
          data-testid="task-ref"
          className="min-h-11 px-2 text-sm text-[var(--ui-muted-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onReference}
        >
          {copied ? `#${task.refNumber} 참조됨 ✓` : `#${task.refNumber} 참조`}
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <section className="flex flex-col gap-3 py-2">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="min-h-11 self-start text-left text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(parent.id)}
            >
              ↳ #{parent.refNumber} {taskTitle(parent)}
            </button>
          ) : null}

          <h1 className="text-2xl leading-snug font-medium break-words">
            {taskTitle(task)}
          </h1>

          <div
            data-testid="status-priority-line"
            className="flex items-center gap-2 text-sm"
          >
            <Select
              value={status}
              onValueChange={(value) => {
                if (typeof value === "string") onStatus(normalizeStatus(value));
              }}
            >
              <SelectTrigger
                data-testid="status-picker"
                aria-label="Status"
                className="inline-flex min-h-11 w-auto min-w-0 items-center gap-1 border-0 bg-transparent p-0"
                style={{ minHeight: 44, minWidth: 0, border: "none", background: "transparent" }}
              >
                <StatusPill status={status} />
              </SelectTrigger>
              <SelectContent>
                {TASK_STATUSES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {STATUS_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-[var(--ui-muted-foreground)]">·</span>
            <Select
              value={priority}
              onValueChange={(value) => {
                if (typeof value === "string") onPriority(normalizePriority(value));
              }}
            >
              <SelectTrigger
                data-testid="priority-picker"
                aria-label="Priority"
                className="inline-flex min-h-11 w-auto min-w-0 items-center gap-1 border-0 bg-transparent p-0"
                style={{ minHeight: 44, minWidth: 0, border: "none", background: "transparent" }}
              >
                <span>{PRIORITY_LABELS[priority]}</span>
              </SelectTrigger>
              <SelectContent>
                {TASK_PRIORITIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {PRIORITY_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <p
            data-testid="task-usage"
            className="text-sm text-[var(--ui-muted-foreground)]"
          >
            {formatTaskUsage(task.costUsd ?? 0, task.tokensUsed ?? 0)}
          </p>

          <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--ui-foreground)]">
            {task.endState}
          </p>
        </section>

        <div className="my-3 h-px bg-[var(--ui-border)]" />

        <section className="flex flex-col gap-3 py-1">
          <ol data-testid="task-steps" className="flex flex-col gap-2">
            {task.steps.map((step, index) => (
              <li key={`${step}-${index}`} className="flex gap-2 leading-relaxed">
                <span aria-hidden>{index < task.currentStep ? "✓" : "·"}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          {task.result ? (
            <p
              data-testid="task-deliverable"
              className="whitespace-pre-wrap break-words leading-relaxed"
            >
              {task.result}
            </p>
          ) : null}

          {childTasks.length > 0 ? (
            <div data-testid="next-tasks" className="flex flex-col gap-1 pt-2">
              <h2 className="text-sm text-[var(--ui-muted-foreground)]">다음 작업</h2>
              {childTasks.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  data-testid="child-link"
                  className="min-h-11 text-left"
                  style={{ minHeight: 44 }}
                  onClick={() => onOpen(child.id)}
                >
                  ↳ {taskTitle(child)}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
