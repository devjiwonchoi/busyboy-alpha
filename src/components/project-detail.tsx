"use client";

import { FormError } from "@/components/form-error";
import { GatewayCreditNotice } from "@/components/gateway-credit-notice";
import { MarkdownMessage } from "@/components/markdown-message";
import { isGatewayInsufficientFundsText } from "@/lib/format-error";
import { PageBackLink } from "@/components/page-back-link";
import { taskHref } from "@/lib/app-routes";
import { parseGithubPullUrl } from "@/lib/task-result";
import { taskTitle } from "@/lib/task-model";
import Link from "next/link";
import { useMemo, useState } from "react";

type ProjectTask = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  refNumber?: number;
  milestoneTitle?: string | null;
  prUrl?: string | null;
};

export type ProjectDetailModel = {
  project: {
    id: string;
    name: string;
    status: string;
    goal: string | null;
    completionCriterion: string | null;
    nextStep: string | null;
    summary: string;
    milestoneCompleted?: number;
    milestoneTotal?: number;
    currentMilestone?: string | null;
    counts?: { done: number; total: number; inProgress: number };
  };
  agent?: { name: string; memoryCount: number };
  milestones: Array<{
    id: string;
    title: string;
    completionCriterion: string;
    tasks: Array<{
      id: string;
      intention: string;
      endState: string;
      status: string;
      refNumber?: number;
      prUrl?: string | null;
    }>;
  }>;
  now?: ProjectTask[];
  next?: ProjectTask[];
  remaining?: ProjectTask[];
  done?: ProjectTask[];
  decisions: Array<{ id: string; kind?: string | null; content: string }>;
  thread: Array<{
    id: string;
    role: string;
    kind: string;
    content: string;
    payload?: Record<string, unknown> | null;
  }>;
};

function milestoneDone(tasks: Array<{ status: string }>) {
  return tasks.length > 0 && tasks.every((task) => task.status === "done" || task.status === "canceled");
}

export function ProjectDetail({
  detail,
  loading,
  error,
  onOpenTask,
  onMessageAgent,
  onRetry,
}: {
  detail: ProjectDetailModel | null;
  loading: boolean;
  error: string | null;
  onOpenTask: (taskId: string) => void;
  onMessageAgent?: () => void;
  onRetry: () => void;
}) {
  const currentId = useMemo(() => {
    if (!detail) return null;
    const open = detail.milestones.find((milestone) => !milestoneDone(milestone.tasks));
    return open?.id ?? detail.milestones[0]?.id ?? null;
  }, [detail]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [showThread, setShowThread] = useState(false);
  const expandedId = openId ?? currentId;
  const pr = useMemo(() => {
    if (!detail) return null;
    for (const milestone of detail.milestones) {
      for (const task of milestone.tasks) {
        const parsed = parseGithubPullUrl(task.prUrl);
        if (parsed) return parsed;
      }
    }
    return null;
  }, [detail]);

  return (
    <div
      data-testid="project-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block md:px-10">
        <PageBackLink href="/tasks" label="Tasks" testId="project-tasks-back" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-2 md:px-10 md:pt-4">
        {loading ? (
          <div
            data-testid="project-loading"
            className="flex flex-col gap-3 py-4"
            aria-busy="true"
            aria-label="Loading project"
          >
            <div className="h-8 w-2/3 animate-pulse rounded bg-[var(--ui-muted)]" />
            <div className="h-10 w-full animate-pulse rounded bg-[var(--ui-muted)]" />
            <div className="h-10 w-full animate-pulse rounded bg-[var(--ui-muted)]" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-6">
            <FormError data-testid="project-error">{error}</FormError>
            <button
              type="button"
              data-testid="project-retry"
              className="min-h-11 cursor-pointer text-sm"
              style={{ minHeight: 44 }}
              onClick={onRetry}
            >
              Retry
            </button>
          </div>
        ) : !detail ? (
          <p className="py-6 text-sm text-[var(--ui-muted-foreground)]">Project not found.</p>
        ) : (
          <div className="mx-auto flex w-full max-w-[720px] flex-col">
            <h1 className="text-[32px] leading-[1.15] font-semibold tracking-[-0.03em] md:text-[40px]">
              {detail.project.name}
            </h1>
            <p className="sr-only" data-testid="project-goal">
              {detail.project.goal || "No goal yet."}
            </p>
            <p className="sr-only" data-testid="project-summary">
              {detail.project.summary}
            </p>
            <p className="sr-only" data-testid="project-next-step">
              {detail.project.nextStep}
            </p>
            <div
              data-testid="project-agent-card"
              className="mt-6 flex items-center gap-3"
            >
              <p className="min-w-0 flex-1 truncate text-[15px] text-[var(--ui-muted-foreground)]">
                Project agent
              </p>
              <button
                type="button"
                data-testid="message-agent"
                className="min-h-11 cursor-pointer px-2 text-[15px] text-[var(--ui-foreground)]"
                style={{ minHeight: 44 }}
                onClick={() => {
                  setShowThread(true);
                  onMessageAgent?.();
                }}
              >
                Message
              </button>
            </div>

            {detail.milestones.length === 0 ? (
              <p className="mt-8 text-sm text-[var(--ui-muted-foreground)]">
                Approve the roadmap in chat to create milestones.
              </p>
            ) : (
              <div data-testid="project-milestones" className="mt-8 flex flex-col">
                {detail.milestones.map((milestone) => {
                  const done = milestoneDone(milestone.tasks);
                  const expanded = expandedId === milestone.id;
                  return (
                    <section
                      key={milestone.id}
                      data-testid="project-milestone"
                      className="border-b border-[var(--ui-border)]"
                    >
                      <button
                        type="button"
                        className="flex min-h-12 w-full cursor-pointer items-center gap-3 py-3 text-left hover:opacity-80"
                        style={{ minHeight: 48 }}
                        onClick={() =>
                          setOpenId((current) =>
                            (current ?? currentId) === milestone.id ? "" : milestone.id,
                          )
                        }
                      >
                        <span
                          className={`min-w-0 flex-1 text-[17px] ${
                            expanded ? "font-semibold" : "font-normal"
                          }`}
                        >
                          {milestone.title}
                        </span>
                        {done ? (
                          <span aria-hidden className="text-[var(--ui-muted-foreground)]">
                            ✓
                          </span>
                        ) : null}
                        <span aria-hidden className="text-[var(--ui-muted-foreground)]">
                          {expanded ? "⌄" : "›"}
                        </span>
                      </button>
                      {expanded
                        ? milestone.tasks.map((task) => {
                            const active =
                              task.status === "needs_you" ||
                              task.status === "ready_for_review" ||
                              task.status === "in_progress";
                            return (
                              <button
                                key={task.id}
                                type="button"
                                data-testid="project-task-row"
                                className="flex min-h-11 w-full cursor-pointer items-center gap-2 py-2 pl-1 text-left hover:opacity-80"
                                style={{ minHeight: 44 }}
                                onClick={() => onOpenTask(task.id)}
                              >
                                {active ? (
                                  <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ui-primary)]"
                                    aria-hidden
                                  />
                                ) : (
                                  <span className="w-1.5 shrink-0" />
                                )}
                                <span
                                  className={`min-w-0 flex-1 text-[16px] ${
                                    active ? "font-medium" : "text-[var(--ui-muted-foreground)]"
                                  }`}
                                >
                                  {taskTitle(task)}
                                </span>
                              </button>
                            );
                          })
                        : null}
                    </section>
                  );
                })}
              </div>
            )}

            {pr ? (
              <a
                href={pr.url}
                target="_blank"
                rel="noreferrer"
                className="mt-6 cursor-pointer text-[16px] text-[var(--ui-foreground)] no-underline hover:underline"
              >
                PR #{pr.number}
              </a>
            ) : (
              <Link
                href="/tasks"
                className="sr-only"
              >
                Tasks
              </Link>
            )}

            <section data-testid="project-more" className="mt-6">
              <button
                type="button"
                data-testid="project-more-toggle"
                className="flex min-h-11 w-full cursor-pointer items-center justify-between text-left text-[15px] text-[var(--ui-muted-foreground)]"
                style={{ minHeight: 44 }}
                onClick={() => setShowMore((current) => !current)}
              >
                More
                <span aria-hidden>{showMore ? "⌄" : "›"}</span>
              </button>
              {showMore ? (
                <div className="flex flex-col gap-3 pb-2">
                  <div
                    data-testid="project-criterion"
                    className="text-sm text-[var(--ui-muted-foreground)]"
                  >
                    <MarkdownMessage>
                      {detail.project.completionCriterion || "No completion criterion yet."}
                    </MarkdownMessage>
                  </div>
                  <div data-testid="project-decisions">
                    {detail.decisions.length === 0 ? (
                      <p className="text-sm text-[var(--ui-muted-foreground)]">
                        No decisions yet.
                      </p>
                    ) : (
                      detail.decisions.map((row) => (
                        <div key={row.id} className="py-2 text-sm">
                          <MarkdownMessage>{row.content}</MarkdownMessage>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="sr-only">
                  <div data-testid="project-criterion">
                    <MarkdownMessage>
                      {detail.project.completionCriterion || "No completion criterion yet."}
                    </MarkdownMessage>
                  </div>
                  <div data-testid="project-decisions">
                    {detail.decisions.map((row) => (
                      <MarkdownMessage key={row.id}>{row.content}</MarkdownMessage>
                    ))}
                  </div>
                </div>
              )}
            </section>
            {showThread || detail.thread.length > 0 ? (
              <section data-testid="project-thread" className="mt-6">
                {detail.thread.map((message) => {
                  const gatewayCredit =
                    message.payload?.gatewayInsufficientFunds === true ||
                    (message.kind === "error" &&
                      (message.payload?.statusCode === 402 ||
                        isGatewayInsufficientFundsText(message.content)));
                  return (
                    <div
                      key={message.id}
                      data-testid={
                        message.role === "user"
                          ? "project-bubble-user"
                          : message.kind === "error"
                            ? "project-bubble-error"
                            : "project-bubble-agent"
                      }
                      className={`mb-2 max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm ${
                        message.role === "user"
                          ? "ml-auto bg-[var(--ui-muted)] text-[var(--ui-foreground)]"
                          : "border border-[var(--ui-border)] bg-[var(--ui-background)]"
                      }`}
                    >
                      {gatewayCredit ? (
                        <GatewayCreditNotice
                          message={
                            message.payload?.gatewayInsufficientFunds === true
                              ? message.content
                              : undefined
                          }
                          href={
                            typeof message.payload?.recoveryHref === "string"
                              ? message.payload.recoveryHref
                              : undefined
                          }
                          label={
                            typeof message.payload?.recoveryLabel === "string"
                              ? message.payload.recoveryLabel
                              : undefined
                          }
                          creditSource={
                            message.payload?.creditSource === "user" ||
                            message.payload?.creditSource === "shared"
                              ? message.payload.creditSource
                              : undefined
                          }
                        />
                      ) : (
                        <MarkdownMessage>{message.content}</MarkdownMessage>
                      )}
                    </div>
                  );
                })}
              </section>
            ) : null}
            <div className="sr-only">
              {detail.milestones.flatMap((milestone) =>
                milestone.tasks.map((task) => (
                  <a key={task.id} href={taskHref(task)}>
                    {taskTitle(task)}
                  </a>
                )),
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
