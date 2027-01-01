"use client";

import { FormError } from "@/components/form-error";
import { MarkdownMessage } from "@/components/markdown-message";
import { PageBackLink } from "@/components/page-back-link";
import { StatusPill } from "@/components/status-pill";
import { taskTitle } from "@/lib/task-model";
import { useState } from "react";

type ProjectTask = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  refNumber?: number;
  milestoneTitle?: string | null;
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
  }>;
};

function TaskLine({
  task,
  onOpenTask,
}: {
  task: ProjectTask;
  onOpenTask: (taskId: string) => void;
}) {
  return (
    <button
      type="button"
      data-testid="project-task-row"
      className="flex min-h-[52px] w-full items-center gap-3 border-b border-black/6 px-1 py-3 text-left dark:border-white/8"
      style={{ minHeight: 52 }}
      onClick={() => onOpenTask(task.id)}
    >
      <span className="min-w-0 flex-1 truncate text-[15px]">{taskTitle(task)}</span>
      <StatusPill status={task.status} />
    </button>
  );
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
  onMessageAgent: () => void;
  onRetry: () => void;
}) {
  const [showThread, setShowThread] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const completed = detail?.project.milestoneCompleted ?? 0;
  const total = detail?.project.milestoneTotal ?? detail?.milestones.length ?? 0;
  const agentName = detail?.agent?.name ?? "Project agent";

  return (
    <div
      data-testid="project-screen"
      className="flex min-h-0 flex-1 flex-col bg-zinc-50 text-[var(--ui-foreground)] dark:bg-black"
    >
      <div className="hidden px-5 pt-6 md:block md:px-10">
        <PageBackLink href="/tasks" label="Tasks" testId="project-tasks-back" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {loading ? (
          <div
            data-testid="project-loading"
            className="flex flex-col gap-3 px-1 py-4"
            aria-busy="true"
            aria-label="Loading project"
          >
            <div className="h-4 w-3/4 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-1 w-full animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-12 w-full animate-pulse rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-10 w-full animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
            <div className="h-10 w-full animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
            <div className="h-10 w-5/6 animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 px-1 py-6">
            <FormError data-testid="project-error">{error}</FormError>
            <button
              type="button"
              data-testid="project-retry"
              className="min-h-11 text-sm"
              style={{ minHeight: 44 }}
              onClick={onRetry}
            >
              Retry
            </button>
          </div>
        ) : !detail ? (
          <p className="px-1 py-6 text-sm text-zinc-500">Project not found.</p>
        ) : (
          <div className="flex flex-col gap-4">
            <section>
              <div data-testid="project-goal" className="text-[15px] text-zinc-600 dark:text-zinc-300">
                <MarkdownMessage>
                  {detail.project.goal || "No goal yet."}
                </MarkdownMessage>
              </div>
              <div className="mt-3 flex h-1 gap-1" aria-hidden>
                {Array.from({ length: Math.max(total, 1) }, (_, index) => (
                  <span
                    key={index}
                    className={`h-1 flex-1 rounded-full ${
                      index < completed ? "bg-blue-500" : "bg-zinc-200 dark:bg-zinc-700"
                    }`}
                  />
                ))}
              </div>
              <p className="sr-only" data-testid="project-summary">
                {detail.project.summary}
              </p>
              <p className="sr-only" data-testid="project-next-step">
                {detail.project.nextStep}
              </p>
            </section>

            <section
              data-testid="project-agent-card"
              className="flex items-center gap-3 rounded-2xl bg-zinc-100 px-3 py-2 dark:bg-zinc-900"
            >
              <span
                aria-hidden
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-blue-50 text-sm font-medium text-blue-700"
              >
                {agentName.charAt(0).toUpperCase()}
              </span>
              <p className="min-w-0 flex-1 truncate font-medium">{agentName}</p>
              <button
                type="button"
                data-testid="message-agent"
                className="min-h-11 rounded-full border border-black/8 bg-white px-3 text-sm dark:border-white/10 dark:bg-zinc-800"
                style={{ minHeight: 44 }}
                onClick={() => {
                  setShowThread(true);
                  onMessageAgent();
                }}
              >
                Message
              </button>
            </section>

            {detail.milestones.length === 0 ? (
              <p className="px-1 text-sm text-zinc-500">
                Approve the roadmap in chat to create milestones.
              </p>
            ) : (
              <div data-testid="project-milestones" className="flex flex-col gap-4">
                {detail.milestones.map((milestone) => (
                  <section key={milestone.id} data-testid="project-milestone">
                    <h2 className="px-1 text-[15px] font-medium">{milestone.title}</h2>
                    {milestone.tasks.map((task) => (
                      <TaskLine key={task.id} task={task} onOpenTask={onOpenTask} />
                    ))}
                  </section>
                ))}
              </div>
            )}

            <section data-testid="project-more">
              <button
                type="button"
                data-testid="project-more-toggle"
                className="flex min-h-11 w-full items-center justify-between px-1 text-left text-[15px] text-zinc-500"
                style={{ minHeight: 44 }}
                onClick={() => setShowMore((current) => !current)}
              >
                More
                <span aria-hidden>›</span>
              </button>
              {showMore ? (
                <div className="flex flex-col gap-3 pb-2">
                  <div data-testid="project-criterion" className="px-1 text-sm text-zinc-500">
                    <MarkdownMessage>
                      {detail.project.completionCriterion || "No completion criterion yet."}
                    </MarkdownMessage>
                  </div>
                  <div data-testid="project-decisions">
                    {detail.decisions.length === 0 ? (
                      <p className="px-1 text-sm text-zinc-500">No decisions yet.</p>
                    ) : (
                      detail.decisions.map((row) => (
                        <div key={row.id} className="px-1 py-2 text-sm">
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
              <section data-testid="project-thread">
                {detail.thread.map((message) => (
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
                        ? "ml-auto bg-[#efefec] text-[#1c1c1c]"
                        : "border border-[var(--ui-border)] bg-[var(--ui-muted)]"
                    }`}
                  >
                    <MarkdownMessage>{message.content}</MarkdownMessage>
                  </div>
                ))}
              </section>
            ) : null}
          </div>
        )}
      </div>

    </div>
  );
}
