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
import { StatusPill } from "@/components/status-pill";
import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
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
import { LOOP_PHASE_LABELS, LOOP_PHASES } from "@/lib/loop-model";
import { isTaskResearchBrief } from "@/lib/research-brief";
import { parseGithubPullUrl } from "@/lib/task-result";
import { MarkdownMessage } from "@/components/markdown-message";
import { PageBackLink } from "@/components/page-back-link";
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

const LOOP_LABELS = LOOP_PHASES.map((phase) => LOOP_PHASE_LABELS[phase]);

const PICKER_CLASS =
  "inline-flex min-h-11 w-auto min-w-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] px-2.5";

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
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="px-5 pt-4">
        <PageBackLink href="/tasks" label="Tasks" testId="task-tasks-back" />
      </div>
      <div className="sr-only">
        <StatusPill status={status} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4 pt-2 md:px-0">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="min-h-11 cursor-pointer self-start text-left text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(parent.id)}
            >
              ↳ #{parent.refNumber} {taskTitle(parent)}
            </button>
          ) : null}

          <header className="flex flex-col gap-4">
            <div className="flex items-start gap-2">
              <h1
                data-testid="task-detail-title"
                className="min-w-0 flex-1 text-[28px] leading-8 font-[750] tracking-[-0.035em] break-words md:text-[36px] md:leading-10"
              >
                {title}
              </h1>
              {onCancel || onDelete ? (
                <Menu
                  onAction={(value) => {
                    if (value === "cancel") onCancel?.();
                    if (value === "delete") setConfirmDelete(true);
                  }}
                >
                  <MenuTrigger
                    data-testid="task-detail-overflow"
                    aria-label="Task actions"
                    className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ui-foreground)]"
                    style={{ minHeight: 44, minWidth: 44 }}
                  >
                    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                      <circle cx="4" cy="10" r="1.8" fill="currentColor" />
                      <circle cx="10" cy="10" r="1.8" fill="currentColor" />
                      <circle cx="16" cy="10" r="1.8" fill="currentColor" />
                    </svg>
                  </MenuTrigger>
                  <MenuContent className="z-50 min-w-40 rounded-xl bg-[var(--ui-background)] p-1 text-[var(--ui-foreground)] shadow-lg">
                    {onCancel && status !== "canceled" && status !== "done" ? (
                      <MenuItem
                        value="cancel"
                        data-testid="task-detail-cancel"
                        className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm"
                      >
                        Cancel
                      </MenuItem>
                    ) : null}
                    {onDelete ? (
                      <MenuItem
                        value="delete"
                        data-testid="task-detail-delete"
                        className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm text-[var(--ui-destructive)]"
                      >
                        Delete
                      </MenuItem>
                    ) : null}
                  </MenuContent>
                </Menu>
              ) : null}
            </div>
            {failed && failureText ? (
              <p className="text-[15px] leading-[22px] text-[var(--ui-foreground)]">
                {failureText}
              </p>
            ) : null}
            {failed && attemptCount > 0 ? (
              <details data-testid="task-recovery-attempts">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[14px] text-[var(--ui-muted-foreground)]">
                  Tried {attemptCount} {attemptCount === 1 ? "thing" : "things"}
                  <RowChevron />
                </summary>
                <ul className="flex flex-col gap-1 pb-2 text-[14px] text-[var(--ui-muted-foreground)]">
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
              className="flex w-full gap-3 overflow-x-auto"
            >
              {LOOP_LABELS.map((label, index) => {
                const complete = status === "done" || index < lifecycle;
                const current = status !== "done" && index === lifecycle;
                const kind: StatusIconKind = complete
                  ? "done"
                  : !current
                    ? "pending"
                    : status === "canceled"
                      ? "pending"
                      : failed
                        ? "failed"
                        : stalled
                          ? "stalled"
                          : waitingOnGithub
                            ? "pending"
                            : "running";
                return (
                  <li
                    key={label}
                    aria-current={current ? "step" : undefined}
                    className={`relative flex min-w-16 flex-col items-center gap-1.5 ${
                      current
                        ? failed
                          ? "font-semibold text-[var(--ui-destructive)]"
                          : stalled
                            ? "font-semibold text-[var(--ui-warning)]"
                            : "font-semibold text-[var(--ui-foreground)]"
                        : "text-[var(--ui-muted-foreground)]"
                    }`}
                  >
                    <StatusIcon kind={kind} size={18} />
                    <span className="whitespace-nowrap text-[12px] leading-4 md:text-[14px]">
                      {label}
                    </span>
                    {index < LOOP_LABELS.length - 1 ? (
                      <span
                        aria-hidden
                        className={`absolute left-[calc(50%+12px)] top-[8px] h-px w-[calc(100%-24px)] ${
                          complete
                            ? "bg-[color-mix(in_srgb,var(--ui-success)_45%,var(--ui-background))]"
                            : "bg-[var(--ui-border)]"
                        }`}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <p data-testid="task-loop-phase" className="sr-only">
              {LOOP_LABELS[lifecycle]}
            </p>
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

          {isTaskResearchBrief(task.researchBrief) ? (
            <section data-testid="task-research-brief">
              <h2 className="mb-2 text-[17px] leading-6 font-bold">Research</h2>
              <p className="text-[15px] leading-[22px]">{task.researchBrief.summary}</p>
              {task.researchBrief.sources.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1">
                  {task.researchBrief.sources.map((source) => {
                    const href = /^https?:\/\//i.test(source.url) ? source.url : null;
                    return (
                      <li key={source.url}>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[14px] text-[var(--ui-foreground)] underline"
                          >
                            {source.title}
                          </a>
                        ) : (
                          <span className="text-[14px] text-[var(--ui-foreground)]">
                            {source.title}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {task.researchBrief.findings.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-[14px] leading-5">
                  {task.researchBrief.findings.map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
              ) : null}
              {task.researchBrief.practices.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-[14px] leading-5">
                  {task.researchBrief.practices.map((practice) => (
                    <li key={practice}>{practice}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {prLink ? (
            <section>
              <h2 className="mb-2 text-[17px] leading-6 font-bold">Result</h2>
              <a
                data-testid="task-loop-pr"
                href={prLink.url}
                target="_blank"
                rel="noreferrer"
                className="tap-row -mx-2 flex min-h-[30px] items-center gap-2 rounded-lg px-2 text-[14px] no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))]"
              >
                <span className="font-semibold text-[var(--ui-running)]">PR #{prLink.number}</span>
                {task.ciState ? (
                  <span className="text-[var(--ui-muted-foreground)]">{task.ciState}</span>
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
              className="text-[14px] text-[var(--ui-muted-foreground)]"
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
              className={
                waitingOnGithub
                  ? "text-[var(--ui-foreground)]"
                  : "text-[var(--ui-destructive)]"
              }
            >
              {task.loopError}
            </p>
          ) : (
            <div data-testid="task-loop-error" className="sr-only" />
          )}

          <details data-testid="task-more" className="group">
            <summary
              data-testid="task-more-toggle"
              className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[14px] text-[var(--ui-muted-foreground)]"
            >
              More
              <RowChevron />
            </summary>
            <div className="flex flex-col gap-3 pt-2 text-[14px] text-[var(--ui-muted-foreground)]">
              <button
                type="button"
                data-testid="task-ref"
                className="min-h-11 text-left"
                onClick={onReference}
              >
                {copied ? `#${task.refNumber} Referenced ✓` : `#${task.refNumber} Reference`}
              </button>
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
                    className="min-h-11 cursor-pointer font-medium"
                  >
                    Work log
                  </summary>
                  <div data-testid="task-deliverable" className="min-w-0 pt-2 leading-relaxed">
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
              <h2 className="text-sm text-[var(--ui-muted-foreground)]">Screenshots</h2>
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
                  className="min-h-11 cursor-pointer text-left"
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
        <div className="sticky bottom-0 bg-[var(--ui-background)] px-6 py-2 md:px-0">
          <div className="mx-auto grid w-full max-w-[760px] grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="task-edit"
              className="flex h-12 items-center justify-center rounded-2xl bg-[var(--ui-muted)] text-[16px] font-semibold"
              onClick={onEdit}
            >
              Edit
            </button>
            <button
              type="button"
              data-testid="task-approve"
              className="flex h-12 items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)]"
              onClick={onApprove}
            >
              Approve
            </button>
          </div>
        </div>
      ) : action ? (
        <div className="sticky bottom-0 bg-[var(--ui-background)] px-6 py-2 md:px-0">
          <div className="mx-auto w-full max-w-[760px]">
            {action.type === "retry" ? (
              <button
                type="button"
                data-testid="task-retry"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)]"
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
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)] no-underline"
              >
                {action.label}
              </a>
            ) : action.type === "verify_check" && typeof action.payload.checkId === "string" ? (
              <Link
                data-testid="task-primary-action"
                href={taskHref(task, `/checks/${action.payload.checkId}`)}
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)] no-underline"
              >
                {action.label}
              </Link>
            ) : action.type === "reconnect_github" || action.type === "add_env_var" ? (
              <Link
                data-testid="task-primary-action"
                href={
                  typeof action.payload.href === "string" ? action.payload.href : "/settings"
                }
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)] no-underline"
              >
                {action.label}
              </Link>
            ) : storedAction ? (
              <button
                type="button"
                data-testid="task-primary-action"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)]"
                disabled={retrying}
                onClick={onNeedsYouAction}
              >
                {retrying ? "Starting…" : action.label}
              </button>
            ) : action.type === "answer" ? (
              <Link
                data-testid="task-primary-action"
                href="/?reply=1"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)] no-underline"
              >
                {action.label}
              </Link>
            ) : (
              <button
                type="button"
                data-testid="task-retry"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--ui-running)] text-[16px] font-semibold text-[var(--ui-background)]"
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
        <DialogBackdrop className="fixed inset-0 bg-[color-mix(in_oklab,var(--ui-foreground)_35%,transparent)]" />
        <DialogContent
          data-testid="task-detail-delete-confirm"
          className="fixed inset-x-4 top-1/3 z-50 mx-auto flex w-full max-w-[360px] flex-col gap-4 rounded-2xl bg-[var(--ui-background)] p-4 text-[var(--ui-foreground)] shadow-lg"
        >
          <DialogTitle className="text-lg font-semibold">Delete this task?</DialogTitle>
          <p className="text-sm text-[var(--ui-muted-foreground)]">
            It will disappear from your lists.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="task-detail-delete-keep"
              className="min-h-11 flex-1 cursor-pointer rounded-lg bg-[var(--ui-muted)] text-sm font-medium"
              style={{ minHeight: 44 }}
              onClick={() => setConfirmDelete(false)}
            >
              Keep
            </button>
            <button
              type="button"
              data-testid="task-detail-delete-confirm-button"
              className="min-h-11 flex-1 cursor-pointer rounded-lg bg-[var(--ui-destructive)] text-sm font-medium text-[var(--ui-background)]"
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
