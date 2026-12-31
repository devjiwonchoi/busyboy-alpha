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
import { canRetryTask } from "@/lib/confirmation-card";
import { LOOP_PHASE_LABELS, normalizeLoopPhase } from "@/lib/loop-model";
import { parseGithubPullUrl } from "@/lib/task-result";
import { MarkdownMessage } from "@/components/markdown-message";
import { MessageAttachments } from "@/components/message-attachments";
import type { PublicAttachment } from "@/lib/attachments/limits";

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
  editRequested?: boolean;
  attachments?: PublicAttachment[];
  loopPhase?: string | null;
  prUrl?: string | null;
  ciState?: string | null;
  loopError?: string | null;
  headBranch?: string | null;
  screenshots?: PublicAttachment[];
};

const PICKER_CLASS =
  "inline-flex min-h-11 w-auto min-w-0 cursor-pointer items-center gap-1 rounded-full border border-black/8 bg-white px-2.5 dark:border-white/10 dark:bg-zinc-900";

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
  onRetry,
  retrying = false,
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
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const status = normalizeStatus(task.status);
  const priority = normalizePriority(task.priority);
  const showRetry = Boolean(onRetry) && canRetryTask(task);
  const prLink = parseGithubPullUrl(task.prUrl);

  return (
    <div
      data-testid="task-detail"
      data-task-id={task.id}
      className="flex min-h-0 flex-1 flex-col bg-zinc-50 text-[var(--ui-foreground)] dark:bg-black"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-black/8 px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 dark:border-white/10">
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
          className="min-h-11 cursor-pointer rounded-full border border-black/8 bg-white px-3 text-sm text-zinc-600 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300"
          style={{ minHeight: 44 }}
          onClick={onReference}
        >
          {copied ? `#${task.refNumber} Referenced ✓` : `#${task.refNumber} Reference`}
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <section className="flex flex-col gap-3 rounded-2xl border border-black/8 bg-white p-4 dark:border-white/10 dark:bg-zinc-900/80">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="min-h-11 self-start text-left text-sm text-zinc-500"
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
                className={PICKER_CLASS}
                style={{ minHeight: 44, minWidth: 0 }}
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
            <span className="text-zinc-500">·</span>
            <Select
              value={priority}
              onValueChange={(value) => {
                if (typeof value === "string") onPriority(normalizePriority(value));
              }}
            >
              <SelectTrigger
                data-testid="priority-picker"
                aria-label="Priority"
                className={PICKER_CLASS}
                style={{ minHeight: 44, minWidth: 0 }}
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

          <MarkdownMessage className="leading-relaxed text-[var(--ui-foreground)]">
            {task.endState}
          </MarkdownMessage>

          {task.loopPhase || task.prUrl || task.loopError ? (
            <div
              data-testid="task-loop"
              className="flex flex-col gap-1 rounded-xl border border-black/8 bg-zinc-50 px-3 py-2 text-sm dark:border-white/10 dark:bg-zinc-950/60"
            >
              <p data-testid="task-loop-phase">
                Loop:{" "}
                {normalizeLoopPhase(task.loopPhase)
                  ? LOOP_PHASE_LABELS[normalizeLoopPhase(task.loopPhase)!]
                  : task.loopPhase || "Align"}
              </p>
              {task.headBranch ? (
                <p data-testid="task-loop-branch">Branch: {task.headBranch}</p>
              ) : null}
              {task.ciState ? (
                <p data-testid="task-loop-ci">CI: {task.ciState}</p>
              ) : null}
              {prLink ? (
                <a
                  data-testid="task-loop-pr"
                  href={prLink.url}
                  className="underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {prLink.url}
                </a>
              ) : null}
              {task.loopError ? (
                <p data-testid="task-loop-error" role="alert" className="text-red-700">
                  {task.loopError}
                </p>
              ) : null}
            </div>
          ) : null}

          {task.attachments && task.attachments.length > 0 ? (
            <div data-testid="task-attachments">
              <MessageAttachments attachments={task.attachments} />
            </div>
          ) : null}

          {task.screenshots && task.screenshots.length > 0 ? (
            <div data-testid="task-screenshots" className="flex flex-col gap-2">
              <h2 className="text-sm text-zinc-500">Screenshots</h2>
              <MessageAttachments attachments={task.screenshots} />
            </div>
          ) : null}

          {showRetry ? (
            <button
              type="button"
              data-testid="task-retry"
              className="min-h-11 self-start rounded-full border border-black/8 bg-white px-4 text-sm font-medium dark:border-white/10 dark:bg-zinc-900"
              style={{ minHeight: 44 }}
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? "Retrying…" : "Retry"}
            </button>
          ) : null}
        </section>

        <section className="mt-3 flex flex-col gap-3 rounded-2xl border border-black/8 bg-white p-4 dark:border-white/10 dark:bg-zinc-900/80">
          <ol data-testid="task-steps" className="flex flex-col gap-2">
            {task.steps.map((step, index) => (
              <li key={`${step}-${index}`} className="flex gap-2 leading-relaxed">
                <span aria-hidden className="text-zinc-500">
                  {index < task.currentStep ? "✓" : "·"}
                </span>
                <MarkdownMessage className="min-w-0 flex-1">{step}</MarkdownMessage>
              </li>
            ))}
          </ol>

          {task.result ? (
            <details
              data-testid="task-work-log"
              className="min-w-0 rounded-xl border border-black/8 bg-zinc-50 px-3 py-2 dark:border-white/10 dark:bg-zinc-950/60"
            >
              <summary
                data-testid="task-work-log-toggle"
                className="min-h-11 cursor-pointer text-sm font-medium"
                style={{ minHeight: 44 }}
              >
                Work log
              </summary>
              <div data-testid="task-deliverable" className="min-w-0 pt-2 leading-relaxed">
                <MarkdownMessage>{task.result}</MarkdownMessage>
              </div>
            </details>
          ) : null}

          {childTasks.length > 0 ? (
            <div data-testid="next-tasks" className="flex flex-col gap-1 pt-2">
              <h2 className="text-sm text-zinc-500">Next tasks</h2>
              {childTasks.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  data-testid="child-link"
                  className="min-h-11 cursor-pointer text-left"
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
