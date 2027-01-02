"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { Icon } from "@/components/icons/icon";
import { StatusPill } from "@/components/status-pill";
import { RowChevron } from "@/components/status-icon";
import { TaskContract } from "@/components/task-contract";
import {
  taskContractShowAlign,
  taskContractSteps,
} from "@/lib/task-contract-view";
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
import { USER_LOOP_STAGE_LABELS, USER_LOOP_STAGES } from "@/lib/loop-model";
import { isTaskResearchBrief, researchSourceType } from "@/lib/research-brief";
import { parseGithubPullUrl } from "@/lib/task-result";
import { MarkdownMessage } from "@/components/markdown-message";
import { PageHeader } from "@/ui/shell";
import { MessageAttachments } from "@/components/message-attachments";
import type { PublicAttachment } from "@/lib/attachments/limits";
import {
  deriveNeedsYouAction,
  isGithubConnectWait,
  loopStepperIndex,
  type NeedsYouAction,
} from "@/lib/task-progress-model";
import Link from "next/link";
import { useState } from "react";

export type TaskStepProgress = {
  id: string;
  sortOrder: number;
  title: string;
  status: string;
  recoveryNote?: string | null;
};

export type TaskCheckProgress = {
  id: string;
  sortOrder: number;
  criterion: string;
  status: string;
  checker: string;
  howChecked?: string | null;
};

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
  researchBrief?: {
    summary: string;
    sources: Array<{ title: string; url: string }>;
    findings: string[];
    practices: string[];
  } | null;
  prUrl?: string | null;
  repoFullName?: string | null;
  ciState?: string | null;
  loopError?: string | null;
  headBranch?: string | null;
  screenshots?: PublicAttachment[];
  stalled?: boolean;
  updatedAt?: string | Date | null;
  shortTitle?: string | null;
  recovering?: { attempt: number; description: string } | null;
  needsYouAction?: NeedsYouAction | null;
  stepProgress?: TaskStepProgress[];
  checks?: TaskCheckProgress[];
};

const LOOP_LABELS = USER_LOOP_STAGES.map((stage) => USER_LOOP_STAGE_LABELS[stage]);

const PICKER_CLASS =
  "inline-flex min-h-tap w-auto min-w-0 cursor-pointer items-center gap-1 rounded-ui-lg border border-border bg-background px-2";

function taskHref(task: { id: string; refNumber: number }, suffix = "") {
  return `/tasks/${task.refNumber}${suffix}`;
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
  onNeedsYouAction,
  onApprove,
  onEdit,
  onCancel,
  onDelete,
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
  onNeedsYouAction?: () => void;
  onApprove?: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
  retrying?: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = normalizeStatus(task.status);
  const priority = normalizePriority(task.priority);
  const prLink = parseGithubPullUrl(task.prUrl);
  const recovering = Boolean(task.recovering);
  const action = task.needsYouAction ?? deriveNeedsYouAction(task);
  const storedAction = Boolean(
    action?.stored || (action as { kind?: string } | null)?.kind,
  );
  const waitingOnGithub = isGithubConnectWait(task);
  const failed =
    !waitingOnGithub &&
    (status === "failed" ||
      storedAction ||
      (status === "needs_you" && canRetryTask(task)) ||
      action?.type === "retry" ||
      action?.type === "reconnect_github");
  const stalled = Boolean(task.stalled) && !failed && status === "in_progress";
  const lifecycle = loopStepperIndex(task.loopPhase, status);
  const steps = taskContractSteps(task);
  const showAlign = taskContractShowAlign(task);
  const title = task.shortTitle?.trim() || taskTitle(task);
  const failureText = (action?.reason || task.loopError || task.result || "").trim();
  const attemptCount = action?.attempts?.length ?? 0;

  return (
    <div
      data-testid="task-detail"
      data-task-id={task.id}
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader
        title={title}
        backHref="/tasks"
        backLabel="Tasks"
        backTestId="task-tasks-back"
        action={
          onCancel || onDelete ? (
            <Menu
              onAction={(value) => {
                if (value === "cancel") onCancel?.();
                if (value === "delete") setConfirmDelete(true);
              }}
            >
              <MenuTrigger
                data-testid="task-detail-overflow"
                aria-label="Task actions"
                className="page-header-action"
              >
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="4" cy="10" r="1.8" fill="currentColor" />
                  <circle cx="10" cy="10" r="1.8" fill="currentColor" />
                  <circle cx="16" cy="10" r="1.8" fill="currentColor" />
                </svg>
              </MenuTrigger>
              <MenuContent className="z-50 rounded-ui-lg bg-background p-1 text-foreground shadow-lg">
                {onCancel && status !== "canceled" && status !== "done" ? (
                  <MenuItem
                    value="cancel"
                    data-testid="task-detail-cancel"
                    className="flex min-h-tap cursor-pointer items-center rounded-ui-lg px-3 text-ui-body"
                  >
                    Cancel
                  </MenuItem>
                ) : null}
                {onDelete ? (
                  <MenuItem
                    value="delete"
                    data-testid="task-detail-delete"
                    className="flex min-h-tap cursor-pointer items-center rounded-ui-lg px-3 text-ui-body text-destructive"
                  >
                    Delete
                  </MenuItem>
                ) : null}
              </MenuContent>
            </Menu>
          ) : null
        }
      />
      <div className="sr-only">
        <StatusPill status={status} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4 pt-2">
        <div className="column flex w-full flex-col gap-6">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="min-h-tap cursor-pointer self-start text-left text-ui-body text-muted-foreground"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(parent.id)}
            >
              ↳ #{parent.refNumber} {taskTitle(parent)}
            </button>
          ) : null}

          <header className="flex flex-col gap-4">
            <h1 data-testid="task-detail-title" className="sr-only">
              {title}
            </h1>
            {failed && failureText ? (
              <p className="text-ui-body leading-ui-body text-foreground">
                {failureText}
              </p>
            ) : null}
            {failed && attemptCount > 0 ? (
              <details data-testid="task-recovery-attempts">
                <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between text-ui-body text-muted-foreground">
                  Tried {attemptCount} {attemptCount === 1 ? "thing" : "things"}
                  <RowChevron />
                </summary>
                <ul className="flex flex-col gap-1 pb-2 text-ui-body text-muted-foreground">
                  {action?.attempts?.map((attempt) => (
                    <li key={`${attempt.at}-${attempt.what}`}>
                      {attempt.what}
                      {attempt.outcome ? ` · ${attempt.outcome}` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <div data-testid="task-loop">
            <ol
              data-testid="task-loop-stepper"
              aria-label="Progress"
              className="grid w-full min-w-0 grid-cols-5 pb-4"
            >
              {LOOP_LABELS.map((label, index) => {
                const complete = status === "done" || index < lifecycle;
                const current = status !== "done" && index === lifecycle;
                const marker = complete
                  ? {
                      name: "check-circle" as const,
                      className: "status-done text-success",
                    }
                  : !current
                    ? {
                        name: "circle" as const,
                        className: "text-muted-foreground",
                      }
                    : failed
                      ? {
                          name: "x-circle" as const,
                          className: "text-destructive",
                        }
                      : stalled
                        ? {
                            name: "warning-circle" as const,
                            className: "text-warning",
                          }
                        : waitingOnGithub || status === "canceled"
                          ? {
                              name: "circle" as const,
                              className: "text-muted-foreground",
                            }
                          : {
                              name: "circle-notch" as const,
                              className: "status-spin text-running",
                            };
                return (
                  <li
                    key={label}
                    aria-current={current ? "step" : undefined}
                    className={`relative flex min-w-0 flex-col items-center gap-2 text-ui-meta leading-ui-meta ${
                      current
                        ? "font-ui-strong text-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    <span className="relative z-10 flex h-icon-lg w-icon-lg items-center justify-center">
                      <Icon name={marker.name} size={24} className={marker.className} />
                    </span>
                    <span className="text-center">{label}</span>
                    {index > 0 ? (
                      <span
                        aria-hidden
                        className="absolute top-0 left-0 right-1/2 mr-4 flex h-icon-lg items-center"
                      >
                        <span
                          className={`h-1 w-full ${
                            complete || current ? "bg-success" : "bg-muted"
                          }`}
                        />
                      </span>
                    ) : null}
                    {index < LOOP_LABELS.length - 1 ? (
                      <span
                        aria-hidden
                        className="absolute top-0 left-1/2 right-0 ml-4 flex h-icon-lg items-center"
                      >
                        <span
                          className={`h-1 w-full ${complete ? "bg-success" : "bg-muted"}`}
                        />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {task.headBranch ? (
              <p data-testid="task-loop-branch" className="sr-only">
                Branch: {task.headBranch}
              </p>
            ) : null}
            {task.ciState ? (
              <p data-testid="task-loop-ci" className="sr-only">
                CI: {task.ciState}
              </p>
            ) : null}
            </div>
          </header>

          <TaskContract
            task={task}
            interactive
            showAlign={showAlign}
            taskHref={(suffix) => taskHref(task, suffix)}
          />

          {prLink ? (
            <section>
              <h2 className="mb-2 text-ui-body leading-ui-body font-ui-strong">Result</h2>
              <a
                data-testid="task-loop-pr"
                href={prLink.url}
                target="_blank"
                rel="noreferrer"
                className="tap-row -mx-2 flex min-h-tap items-center gap-2 rounded-ui-lg px-2 text-ui-body no-underline hover:bg-pressed"
              >
                <span className="font-ui-strong text-running">PR #{prLink.number}</span>
                {task.ciState ? (
                  <span className="text-muted-foreground">{task.ciState}</span>
                ) : null}
                <RowChevron />
              </a>
            </section>
          ) : (
            <div data-testid="task-loop-pr" className="sr-only" />
          )}

          {recovering && !steps.some((step) => step.recoveryNote) ? (
            <p
              data-testid="task-recovering"
              className="text-ui-body text-muted-foreground"
            >
              {task.recovering?.description || "Recovering"}
            </p>
          ) : recovering ? (
            <div data-testid="task-recovering" className="sr-only">
              {steps.find((step) => step.recoveryNote)?.recoveryNote ||
                task.recovering?.description ||
                "Recovering"}
            </div>
          ) : null}

          {task.loopError ? (
            <p
              data-testid="task-loop-error"
              role={waitingOnGithub ? "status" : "alert"}
              className={waitingOnGithub ? "text-foreground" : "text-destructive"}
            >
              {task.loopError}
            </p>
          ) : (
            <div data-testid="task-loop-error" className="sr-only" />
          )}

          {isTaskResearchBrief(task.researchBrief) ? (
            <section data-testid="task-research-brief">
              <h2 className="mb-2 text-ui-body leading-ui-body font-ui-strong">Research</h2>
              <p className="text-ui-body leading-ui-body">{task.researchBrief.summary}</p>
              {task.researchBrief.sources.length > 0 ? (
                <ul className="mt-2 flex flex-col">
                  {task.researchBrief.sources.map((source) => {
                    const href = /^https?:\/\//i.test(source.url) ? source.url : null;
                    const typeLabel = researchSourceType(source.url);
                    const row = (
                      <>
                        <svg
                          aria-hidden
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="shrink-0 text-muted-foreground"
                        >
                          <path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5m2.5 4.2a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" />
                        </svg>
                        <span className="min-w-0 flex-1 text-ui-body leading-ui-body">
                          {source.title}
                        </span>
                        <span className="shrink-0 text-ui-meta leading-ui-meta text-muted-foreground">
                          {typeLabel}
                        </span>
                        {href ? <RowChevron /> : null}
                      </>
                    );
                    return (
                      <li key={source.url}>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="tap-row -mx-2 flex min-h-tap items-center gap-3 rounded-ui-lg px-2 no-underline hover:bg-pressed"
                          >
                            {row}
                          </a>
                        ) : (
                          <div className="flex min-h-tap items-center gap-3">{row}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          ) : null}

          <details data-testid="task-more" className="group">
            <summary
              data-testid="task-more-toggle"
              className="flex min-h-tap cursor-pointer list-none items-center justify-between text-ui-body text-muted-foreground"
            >
              More
              <RowChevron />
            </summary>
            <div className="flex flex-col gap-3 pt-2 text-ui-body text-muted-foreground">
              <button
                type="button"
                data-testid="task-ref"
                className="min-h-tap text-left"
                onClick={onReference}
              >
                {copied ? `#${task.refNumber} Referenced ✓` : `#${task.refNumber} Reference`}
              </button>
              <div
                data-testid="status-priority-line"
                className="flex items-center gap-2 text-ui-body"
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
                    <StatusPill status={status} testId={null} />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_STATUSES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {STATUS_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
              {task.result ? (
                <details data-testid="task-work-log">
                  <summary
                    data-testid="task-work-log-toggle"
                    className="min-h-tap cursor-pointer font-ui-strong"
                  >
                    Work log
                  </summary>
                  <div data-testid="task-deliverable" className="min-w-0 pt-2 leading-ui-body">
                    <MarkdownMessage>{task.result}</MarkdownMessage>
                  </div>
                </details>
              ) : null}
            </div>
          </details>

          <p data-testid="task-usage" className="sr-only">
            {formatTaskUsage(task.costUsd ?? 0, task.tokensUsed ?? 0)}
          </p>
          {task.attachments && task.attachments.length > 0 ? (
            <div data-testid="task-attachments">
              <MessageAttachments attachments={task.attachments} />
            </div>
          ) : null}
          {task.screenshots && task.screenshots.length > 0 ? (
            <div data-testid="task-screenshots" className="flex flex-col gap-2">
              <h2 className="text-ui-body text-muted-foreground">Screenshots</h2>
              <MessageAttachments attachments={task.screenshots} />
            </div>
          ) : null}
          {childTasks.length > 0 ? (
            <div data-testid="next-tasks" className="flex flex-col gap-1">
              {childTasks.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  data-testid="child-link"
                  className="min-h-tap cursor-pointer text-left"
                  onClick={() => onOpen(child.id)}
                >
                  ↳ {taskTitle(child)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {recovering ? null : showAlign ? (
        <div className="sticky bottom-0 bg-background py-2">
          <div className="column grid w-full grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="task-edit"
              className="flex h-control items-center justify-center rounded-ui-lg bg-muted text-ui-body font-ui-strong"
              onClick={onEdit}
            >
              Edit
            </button>
            <button
              type="button"
              data-testid="task-approve"
              className="flex h-control items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background"
              onClick={onApprove}
            >
              Approve
            </button>
          </div>
        </div>
      ) : action ? (
        <div className="sticky bottom-0 bg-background py-2">
          <div className="column w-full">
            {action.type === "retry" ? (
              <button
                type="button"
                data-testid="task-retry"
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background"
                disabled={retrying}
                onClick={onRetry}
              >
                {retrying ? "Retrying…" : action.label}
              </button>
            ) : action.type === "review_pr" && prLink ? (
              <a
                data-testid="task-primary-action"
                href={prLink.url}
                target="_blank"
                rel="noreferrer"
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background no-underline"
              >
                {action.label}
              </a>
            ) : action.type === "verify_check" && typeof action.payload.checkId === "string" ? (
              <Link
                data-testid="task-primary-action"
                href={taskHref(task, `/checks/${action.payload.checkId}`)}
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background no-underline"
              >
                {action.label}
              </Link>
            ) : action.type === "reconnect_github" || action.type === "add_env_var" ? (
              <Link
                data-testid="task-primary-action"
                href={
                  typeof action.payload.href === "string" ? action.payload.href : "/settings"
                }
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background no-underline"
              >
                {action.label}
              </Link>
            ) : storedAction ? (
              <button
                type="button"
                data-testid="task-primary-action"
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background"
                disabled={retrying}
                onClick={onNeedsYouAction}
              >
                {retrying ? "Starting…" : action.label}
              </button>
            ) : action.type === "answer" ? (
              <Link
                data-testid="task-primary-action"
                href="/?reply=1"
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background no-underline"
              >
                {action.label}
              </Link>
            ) : (
              <button
                type="button"
                data-testid="task-retry"
                className="flex h-control w-full items-center justify-center rounded-ui-lg bg-running text-ui-body font-ui-strong text-background"
                disabled={retrying}
                onClick={onRetry}
              >
                {action.label}
              </button>
            )}
          </div>
        </div>
      ) : null}
      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(false);
        }}
      >
        <DialogBackdrop className="fixed inset-0 bg-foreground/35" />
        <DialogContent
          data-testid="task-detail-delete-confirm"
          className="fixed inset-x-4 top-1/3 z-50 mx-auto flex w-full max-w-ui-page flex-col gap-4 rounded-ui-lg bg-background p-4 text-foreground shadow-lg"
        >
          <DialogTitle className="text-ui-section font-ui-strong">Delete this task?</DialogTitle>
          <p className="text-ui-body text-muted-foreground">
            It will disappear from your lists.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="task-detail-delete-keep"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-muted text-ui-body font-ui-strong"
              style={{ minHeight: 44 }}
              onClick={() => setConfirmDelete(false)}
            >
              Keep
            </button>
            <button
              type="button"
              data-testid="task-detail-delete-confirm-button"
              className="min-h-tap flex-1 cursor-pointer rounded-ui-lg bg-destructive text-ui-body font-ui-strong text-background"
              style={{ minHeight: 44 }}
              onClick={() => {
                setConfirmDelete(false);
                onDelete?.();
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
