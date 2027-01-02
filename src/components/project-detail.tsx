"use client";

import { FormError } from "@/components/form-error";
import { Icon } from "@/components/icons";
import { GatewayCreditNotice } from "@/components/gateway-credit-notice";
import { MarkdownMessage } from "@/components/markdown-message";
import { isGatewayInsufficientFundsText } from "@/lib/format-error";
import { taskHref } from "@/lib/app-routes";
import { parseGithubPullUrl } from "@/lib/task-result";
import { taskTitle } from "@/lib/task-model";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader } from "@/ui/shell";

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
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader
        title={detail?.project.name}
        backHref="/tasks"
        backLabel="Tasks"
        backTestId="project-tasks-back"
      />
      <ScrollArea>
        <div className="column pb-8 pt-2">
        {loading ? (
          <div
            data-testid="project-loading"
            className="flex flex-col gap-3 py-4"
            aria-busy="true"
            aria-label="Loading project"
          >
            <div className="h-8 w-2/3 animate-pulse rounded-ui bg-muted" />
            <div className="h-8 w-full animate-pulse rounded-ui bg-muted" />
            <div className="h-8 w-full animate-pulse rounded-ui bg-muted" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-6">
            <FormError data-testid="project-error">{error}</FormError>
            <button
              type="button"
              data-testid="project-retry"
              className="min-h-tap cursor-pointer text-ui-body"
              style={{ minHeight: 44 }}
              onClick={onRetry}
            >
              Retry
            </button>
          </div>
        ) : !detail ? (
          <p className="py-6 text-ui-body text-muted-foreground">Project not found.</p>
        ) : (
          <div className="flex w-full flex-col">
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
              <p className="min-w-0 flex-1 truncate text-ui-body text-muted-foreground">
                Project agent
              </p>
              <button
                type="button"
                data-testid="message-agent"
                className="min-h-tap cursor-pointer px-2 text-ui-body text-foreground"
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
              <p className="mt-8 text-ui-body text-muted-foreground">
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
                      className="border-b border-border"
                    >
                      <button
                        type="button"
                        className="flex min-h-control w-full cursor-pointer items-center gap-3 py-3 text-left hover:opacity-80"
                        style={{ minHeight: 48 }}
                        onClick={() =>
                          setOpenId((current) =>
                            (current ?? currentId) === milestone.id ? "" : milestone.id,
                          )
                        }
                      >
                        <span
                          className={`min-w-0 flex-1 text-ui-body ${
                            expanded ? "font-ui-strong" : "font-normal"
                          }`}
                        >
                          {milestone.title}
                        </span>
                        {done ? (
                          <span aria-hidden className="text-muted-foreground">
                            <Icon name="check" size={16} />
                          </span>
                        ) : null}
                        <span aria-hidden className="text-muted-foreground">
                          <Icon name={expanded ? "caret-down" : "caret-right"} size={16} />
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
                                className="flex min-h-tap w-full cursor-pointer items-center gap-2 py-2 pl-1 text-left hover:opacity-80"
                                style={{ minHeight: 44 }}
                                onClick={() => onOpenTask(task.id)}
                              >
                                {active ? (
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-ui-lg bg-primary"
                                    aria-hidden
                                  />
                                ) : (
                                  <span className="w-2 shrink-0" />
                                )}
                                <span
                                  className={`min-w-0 flex-1 text-ui-body ${
                                    active ? "font-ui-strong" : "text-muted-foreground"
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
                className="mt-6 cursor-pointer text-ui-body text-foreground no-underline hover:underline"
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
                className="flex min-h-tap w-full cursor-pointer items-center justify-between text-left text-ui-body text-muted-foreground"
                style={{ minHeight: 44 }}
                onClick={() => setShowMore((current) => !current)}
              >
                More
                <span aria-hidden>
                  <Icon name={showMore ? "caret-down" : "caret-right"} size={16} />
                </span>
              </button>
              {showMore ? (
                <div className="flex flex-col gap-3 pb-2">
                  <div
                    data-testid="project-criterion"
                    className="text-ui-body text-muted-foreground"
                  >
                    <MarkdownMessage>
                      {detail.project.completionCriterion || "No completion criterion yet."}
                    </MarkdownMessage>
                  </div>
                  <div data-testid="project-decisions">
                    {detail.decisions.length === 0 ? (
                      <p className="text-ui-body text-muted-foreground">
                        No decisions yet.
                      </p>
                    ) : (
                      detail.decisions.map((row) => (
                        <div key={row.id} className="py-2 text-ui-body">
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
                      className={`mb-2 max-w-ui-bubble rounded-ui-lg px-4 py-2 text-ui-body ${
                        message.role === "user"
                          ? "ml-auto rounded-br-ui bg-primary text-primary-foreground"
                          : "rounded-bl-ui bg-muted text-foreground"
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
      </ScrollArea>
    </div>
  );
}
