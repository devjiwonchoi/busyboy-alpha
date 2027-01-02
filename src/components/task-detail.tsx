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
import { DotsThreeIcon } from "@/ui/icons";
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
import {
  CODING_PR_STATE_LABELS,
  codingSessionsForTask,
  type CodingPrState,
  type TaskCodingSession,
} from "@/lib/task-coding-sessions";
import type { IconName } from "@/components/icons";

import { MarkdownMessage } from "@/components/markdown-message";
import { SectionHeader } from "@/ui/layout";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader } from "@/ui/shell";
import { MessageAttachments } from "@/components/message-attachments";
import type { PublicAttachment } from "@/lib/attachments/limits";
import {
  deriveNeedsYouAction,
  isGithubConnectWait,
  loopStepperIndex,
  uiActionFromStored,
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
  prState?: string | null;
  codingSessions?: TaskCodingSession[] | null;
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

const CODING_PR_ICON: Record<CodingPrState, { name: IconName; className: string }> = {
  open: { name: "git-pull-request", className: "c-success" },
  merged: { name: "git-merge", className: "c-merged" },
  closed: { name: "git-pull-request-closed", className: "c-destructive" },
  canceled: { name: "x-circle", className: "muted" },
};

function stageMarker(input: {
  index: number;
  stage: number;
  status: string;
  failed: boolean;
  githubWait: boolean;
}) {
  if (input.status === "done" || input.index < input.stage) {
    return { cls: "is-done", name: "check-circle" as const, iconClass: "status-done c-success" };
  }
  if (input.index === input.stage) {
    if (input.failed || input.status === "failed") {
      return { cls: "is-failed", name: "x-circle" as const, iconClass: "c-destructive" };
    }
    if (input.status === "canceled") {
      return { cls: "is-current", name: "x-circle" as const, iconClass: "muted" };
    }
    if (input.status === "todo" || (input.status === "needs_you" && input.stage === 0)) {
      return { cls: "is-current", name: "circle" as const, iconClass: "muted" };
    }
    if (input.status === "needs_you" && input.githubWait) {
      return { cls: "is-current", name: "circle-notch" as const, iconClass: "status-spin c-running spin" };
    }
    if (input.status === "needs_you") {
      return { cls: "is-current", name: "human" as const, iconClass: "c-needs" };
    }
    return { cls: "is-current", name: "circle-notch" as const, iconClass: "status-spin c-running spin" };
  }
  return { cls: "", name: "stage-upcoming" as const, iconClass: "stage-upcoming" };
}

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
  const codingSessions = codingSessionsForTask(task, childTasks);
  const recovering = Boolean(task.recovering);
  const action =
    task.needsYouAction &&
    typeof task.needsYouAction === "object" &&
    "kind" in task.needsYouAction &&
    !("type" in task.needsYouAction)
      ? (uiActionFromStored(task.needsYouAction) ?? deriveNeedsYouAction(task))
      : (task.needsYouAction ?? deriveNeedsYouAction(task));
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
  const lifecycle = loopStepperIndex(task.loopPhase, status);
  const steps = taskContractSteps(task);
  const showAlign = taskContractShowAlign(task);
  const title = task.shortTitle?.trim() || taskTitle(task);
  const failureText = (action?.reason || task.loopError || task.result || "").trim();
  const attemptCount = action?.attempts?.length ?? 0;
  const reason = (action?.reason || (failed ? failureText : "") || "").trim();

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
                <DotsThreeIcon size={24} />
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
      <ScrollArea>
        <div className="column page-pad">
          {parent ? (
            <button
              type="button"
              data-testid="parent-link"
              className="min-h-tap cursor-pointer self-start text-left t-body muted"
              style={{ minHeight: 44 }}
              onClick={() => onOpen(parent.id)}
            >
              ↳ #{parent.refNumber} {taskTitle(parent)}
            </button>
          ) : null}

          <header>
            <h1 data-testid="task-detail-title" className="sr-only">
              {title}
            </h1>
            {reason ? (
              <div className="status-reason">
                <Icon
                  name={
                    status === "failed"
                      ? "x-circle"
                      : status === "needs_you"
                        ? "attention"
                        : status === "in_progress"
                          ? "circle-notch"
                          : status === "done"
                            ? "check-circle"
                            : "circle"
                  }
                  size={20}
                  className={
                    status === "failed"
                      ? "c-destructive"
                      : status === "needs_you"
                        ? "c-needs"
                        : status === "in_progress"
                          ? "c-running spin"
                          : status === "done"
                            ? "c-success"
                            : "muted"
                  }
                />
                <p className="t-body grow">{reason}</p>
              </div>
            ) : failed && failureText ? (
              <p className="t-body">{failureText}</p>
            ) : null}
            {failed && attemptCount > 0 ? (
              <details data-testid="task-recovery-attempts">
                <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between t-body muted">
                  Tried {attemptCount} {attemptCount === 1 ? "thing" : "things"}
                  <Icon name="caret-right" size={16} />
                </summary>
                <ul className="flex flex-col gap-1 pb-2 t-body muted">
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
              className="stage-bar"
            >
              {LOOP_LABELS.map((label, index) => {
                const marker = stageMarker({
                  index,
                  stage: lifecycle,
                  status,
                  failed: status === "failed",
                  githubWait: waitingOnGithub,
                });
                const current = marker.cls === "is-current" || marker.cls === "is-failed";
                return (
                  <li
                    key={label}
                    aria-current={current ? "step" : undefined}
                    className={`bar-step ${marker.cls}`}
                  >
                    <Icon name={marker.name} size={24} className={marker.iconClass} />
                    <span>{label}</span>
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

          <div className="sections">
          <TaskContract
            task={task}
            interactive
            showAlign={showAlign}
            taskHref={(suffix) => taskHref(task, suffix)}
            stepsHeading="Subtasks"
            endStateAfterSteps
            afterSteps={
              codingSessions.length > 0 ? (
                <section className="section" data-coding="" data-testid="task-coding">
                  <SectionHeader>Coding</SectionHeader>
                  <ul className="stack stack-1">
                    {codingSessions.map((session, index) => {
                      const link = parseGithubPullUrl(session.prUrl);
                      const state = CODING_PR_ICON[session.prState];
                      const label = CODING_PR_STATE_LABELS[session.prState];
                      return (
                        <li
                          key={session.id}
                          data-coding-session={session.id}
                          data-pr-state={session.prState}
                        >
                          <a
                            data-testid={index === 0 ? "task-loop-pr" : "task-coding-session"}
                            data-pr-state={session.prState}
                            href={session.prUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="check-row coding-row"
                            aria-label={`${session.text}, PR #${link?.number ?? ""}, ${label}`}
                          >
                            <Icon name={state.name} size={20} className={state.className} />
                            <span className="grow row-text">
                              <span className="t-body">{session.text}</span>
                            </span>
                            <span className="coding-meta t-meta muted">
                              <span>PR #{link?.number}</span>
                              <span className={state.className}>{label}</span>
                            </span>
                            <span className="trail">
                              <Icon name="caret-right" size={16} />
                            </span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : (
                <div data-testid="task-loop-pr" className="sr-only" />
              )
            }
          />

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

          {task.loopError && task.loopError !== reason ? (
            <p
              data-testid="task-loop-error"
              role={waitingOnGithub ? "status" : "alert"}
              className={waitingOnGithub ? "t-body" : "t-body c-destructive"}
            >
              {task.loopError}
            </p>
          ) : task.loopError ? (
            <p
              data-testid="task-loop-error"
              role={waitingOnGithub ? "status" : "alert"}
              className="sr-only"
            >
              {task.loopError}
            </p>
          ) : (
            <div data-testid="task-loop-error" className="sr-only" />
          )}

          {isTaskResearchBrief(task.researchBrief) ? (
            <section className="section" data-testid="task-research-brief">
              <SectionHeader>Research</SectionHeader>
              <p className="t-body">{task.researchBrief.summary}</p>
              {task.researchBrief.sources.length > 0 ? (
                <div className="stack stack-1">
                  {task.researchBrief.sources.map((source) => {
                    const href = /^https?:\/\//i.test(source.url) ? source.url : null;
                    const typeLabel = researchSourceType(source.url);
                    const row = (
                      <>
                        <Icon name="globe" size={20} className="muted" />
                        <span className="t-body grow">{source.title}</span>
                        <span className="t-meta muted">{typeLabel}</span>
                        {href ? (
                          <span className="trail">
                            <Icon name="caret-right" size={16} />
                          </span>
                        ) : null}
                      </>
                    );
                    return href ? (
                      <a
                        key={source.url}
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="check-row"
                      >
                        {row}
                      </a>
                    ) : (
                      <div key={source.url} className="check-row is-static">
                        {row}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
          </div>

          <details data-testid="task-more" className="group">
            <summary
              data-testid="task-more-toggle"
              className="flex min-h-tap cursor-pointer list-none items-center justify-between text-ui-body text-muted-foreground"
            >
              More
              <Icon name="caret-right" size={16} />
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
              <SectionHeader>Screenshots</SectionHeader>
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
                  data-subtask-status={normalizeStatus(child.status) === "canceled" ? "canceled" : normalizeStatus(child.status)}
                  className="min-h-tap cursor-pointer text-left"
                  onClick={() => onOpen(child.id)}
                >
                  {normalizeStatus(child.status) === "canceled" ? (
                    <Icon name="x-circle" size={20} className="status-icon muted" />
                  ) : null}
                  <span className="t-body">↳ {taskTitle(child)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </ScrollArea>

      {recovering ? null : showAlign ? (
        <div className="sticky-action">
          <div className="column btn-pair">
            <button
              type="button"
              data-testid="task-edit"
              className="btn btn-secondary"
              onClick={onEdit}
            >
              Edit
            </button>
            <button
              type="button"
              data-testid="task-approve"
              className="btn btn-primary"
              onClick={onApprove}
            >
              Approve
            </button>
          </div>
        </div>
      ) : action ? (
        <div className="sticky-action">
          <div className="column">
            {action.type === "retry" ? (
              <button
                type="button"
                data-testid="task-retry"
                className="btn btn-primary btn-block"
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
                className="btn btn-primary btn-block"
              >
                {action.label}
              </a>
            ) : action.type === "verify_check" && typeof action.payload.checkId === "string" ? (
              <Link
                data-testid="task-primary-action"
                href={taskHref(task, `/checks/${action.payload.checkId}`)}
                className="btn btn-primary btn-block"
              >
                {action.label}
              </Link>
            ) : action.type === "reconnect_github" || action.type === "add_env_var" ? (
              <Link
                data-testid="task-primary-action"
                href={
                  typeof action.payload.href === "string" ? action.payload.href : "/settings"
                }
                className="btn btn-primary btn-block"
              >
                {action.label}
              </Link>
            ) : storedAction ? (
              <button
                type="button"
                data-testid="task-primary-action"
                className="btn btn-primary btn-block"
                disabled={retrying}
                onClick={onNeedsYouAction}
              >
                {retrying ? "Starting…" : action.label}
              </button>
            ) : action.type === "answer" ? (
              <Link
                data-testid="task-primary-action"
                href="/?reply=1"
                className="btn btn-primary btn-block"
              >
                {action.label}
              </Link>
            ) : (
              <button
                type="button"
                data-testid="task-retry"
                className="btn btn-primary btn-block"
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
