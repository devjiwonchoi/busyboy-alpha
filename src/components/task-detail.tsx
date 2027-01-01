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
import { parseGithubPullUrl } from "@/lib/task-result";
import {
  LOOP_PHASE_LABELS,
  normalizeLoopPhase,
} from "@/lib/loop-model";
import { MarkdownMessage } from "@/components/markdown-message";
import { MessageAttachments } from "@/components/message-attachments";
import { PageBackLink } from "@/components/page-back-link";
import type { PublicAttachment } from "@/lib/attachments/limits";
import Link from "next/link";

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
  needsYouAction?: {
    kind?: string | null;
    payload?: Record<string, unknown> | null;
  } | null;
  headBranch?: string | null;
  screenshots?: PublicAttachment[];
  stalled?: boolean;
  updatedAt?: string | Date | null;
};

const PICKER_CLASS =
  "inline-flex min-h-11 w-auto min-w-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] px-2.5";

function statusLabel(status: string) {
  const normalized = normalizeStatus(status);
  if (normalized === "ready_for_review") return "Ready for review";
  if (normalized === "needs_you") return "Needs you";
  if (normalized === "in_progress") return "In progress";
  if (normalized === "failed") return "Failed";
  if (normalized === "todo") return "Next";
  return STATUS_LABELS[normalized];
}

export function TaskDetail({
  task,
  parent,
  childTasks,
  copied,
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
  const ready = status === "ready_for_review" || status === "needs_you";

  return (
    <div
      data-testid="task-detail"
      data-task-id={task.id}
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block md:px-10">
        <PageBackLink href="/tasks" label="Tasks" testId="task-tasks-back" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-2 md:px-10 md:pt-4">
        <div className="mx-auto flex w-full max-w-[720px] flex-col">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="mb-3 min-h-11 cursor-pointer self-start text-left text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(parent.id)}
            >
              ↳ #{parent.refNumber} {taskTitle(parent)}
            </button>
          ) : null}

          <h1 className="text-[32px] leading-[1.15] font-semibold tracking-[-0.03em] md:text-[40px]">
            {taskTitle(task)}
          </h1>
          <div className="mt-3 text-[16px] leading-[1.45] text-[var(--ui-muted-foreground)]">
            <MarkdownMessage>{task.endState}</MarkdownMessage>
          </div>

          <p className="mt-8 text-[16px] font-semibold">{statusLabel(status)}</p>
          {prLink ? (
            <a
              data-testid="task-loop-pr"
              href={prLink.url}
              className="mt-2 cursor-pointer text-[16px] text-[var(--ui-foreground)] no-underline hover:underline"
              target="_blank"
              rel="noreferrer"
            >
              PR #{prLink.number}
            </a>
          ) : null}

          {ready ? (
            <Link
              href="/"
              className="mt-6 inline-flex min-h-11 w-fit cursor-pointer items-center rounded-xl bg-[var(--ui-primary)] px-4 text-[15px] font-semibold text-[var(--ui-primary-foreground)] no-underline hover:opacity-90"
              style={{ minHeight: 44 }}
            >
              Approve merge
            </Link>
          ) : null}

          <button
            type="button"
            data-testid="task-ref"
            className="mt-3 min-h-11 text-left text-sm text-[var(--ui-muted-foreground)]"
            onClick={onReference}
          >
            {copied ? `#${task.refNumber} Referenced ✓` : `#${task.refNumber} Reference`}
          </button>

          <div
            data-testid="status-priority-line"
            className="mt-8 flex items-center gap-2 text-sm"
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

          <p data-testid="task-usage" className="sr-only">
            {formatTaskUsage(task.costUsd ?? 0, task.tokensUsed ?? 0)}
          </p>
          <div data-testid="task-loop-stepper" className="sr-only">
            <p data-testid="task-loop-phase">
              {LOOP_PHASE_LABELS[normalizeLoopPhase(task.loopPhase) ?? "align"]}
            </p>
          </div>

          {task.headBranch || task.ciState || task.loopError || (status === "failed" && task.result) ? (
            <div data-testid="task-loop" className="mt-4 text-sm text-[var(--ui-muted-foreground)]">
              {task.headBranch ? (
                <p data-testid="task-loop-branch">Branch: {task.headBranch}</p>
              ) : null}
              {task.ciState ? <p data-testid="task-loop-ci">CI: {task.ciState}</p> : null}
              {task.loopError || (status === "failed" && task.result) ? (
                <p data-testid="task-loop-error" role="alert" className="text-[var(--ui-destructive)]">
                  {task.loopError || task.result}
                </p>
              ) : null}
            </div>
          ) : (
            <div data-testid="task-loop" className="sr-only" />
          )}

          {task.attachments && task.attachments.length > 0 ? (
            <div data-testid="task-attachments" className="mt-4">
              <MessageAttachments attachments={task.attachments} />
            </div>
          ) : null}

          {task.screenshots && task.screenshots.length > 0 ? (
            <div data-testid="task-screenshots" className="mt-4 flex flex-col gap-2">
              <h2 className="text-sm text-[var(--ui-muted-foreground)]">Screenshots</h2>
              <MessageAttachments attachments={task.screenshots} />
            </div>
          ) : null}

          {showRetry ? (
            <button
              type="button"
              data-testid="task-retry"
              className="mt-4 min-h-11 cursor-pointer self-start rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] px-4 text-sm font-medium"
              style={{ minHeight: 44 }}
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? "Retrying…" : "Retry"}
            </button>
          ) : null}

          <ol data-testid="task-steps" className="sr-only">
            {task.steps.map((step, index) => (
              <li key={`${step}-${index}`}>{step}</li>
            ))}
          </ol>

          {task.result ? (
            <details data-testid="task-work-log" className="mt-6">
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
            <div data-testid="next-tasks" className="mt-4 flex flex-col gap-1">
              <h2 className="text-sm text-[var(--ui-muted-foreground)]">Next tasks</h2>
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
        </div>
      </div>
    </div>
  );
}
