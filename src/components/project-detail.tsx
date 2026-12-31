"use client";

import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { FormError } from "@/components/form-error";
import { taskTitle } from "@/lib/task-model";
import { useRef, useState } from "react";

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
  dimmed,
  onOpenTask,
}: {
  task: ProjectTask;
  dimmed?: boolean;
  onOpenTask: (taskId: string) => void;
}) {
  return (
    <button
      type="button"
      data-testid="project-task-row"
      className={`flex min-h-[52px] w-full items-center gap-3 border-b border-black/6 px-1 py-3 text-left dark:border-white/8 ${
        dimmed ? "text-zinc-400" : ""
      }`}
      style={{ minHeight: 52 }}
      onClick={() => onOpenTask(task.id)}
    >
      <span
        aria-hidden
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          dimmed ? "border border-zinc-300" : "bg-blue-500"
        }`}
      />
      <span className="min-w-0 flex-1 truncate text-[15px]">{taskTitle(task)}</span>
    </button>
  );
}

export function ProjectDetail({
  detail,
  loading,
  error,
  onBack,
  onOpenTask,
  onSend,
  onRetry,
}: {
  detail: ProjectDetailModel | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onOpenTask: (taskId: string) => void;
  onSend: (content: string) => Promise<void>;
  onRetry: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showThread, setShowThread] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const completed = detail?.project.milestoneCompleted ?? 0;
  const total = detail?.project.milestoneTotal ?? detail?.milestones.length ?? 0;
  const now = detail?.now ?? [];
  const next = detail?.next ?? [];
  const remaining = detail?.remaining ?? [];
  const done = detail?.done ?? [];
  const agentName = detail?.agent?.name ?? "Project agent";

  return (
    <div
      data-testid="project-screen"
      className="flex min-h-0 flex-1 flex-col bg-zinc-50 text-[var(--ui-foreground)] dark:bg-black"
    >
      <header className="flex shrink-0 items-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1">
        <button
          type="button"
          data-testid="project-back"
          className="min-h-11 px-2 text-left text-sm"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ Projects
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {loading ? (
          <p data-testid="project-loading" className="px-1 py-6 text-sm text-zinc-500">
            Loading project…
          </p>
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
              <h1 className="text-2xl font-semibold">{detail.project.name}</h1>
              <p data-testid="project-goal" className="mt-1 text-sm text-zinc-500">
                {detail.project.goal || "No goal yet."}
              </p>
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
                  composerRef.current?.querySelector("textarea")?.focus();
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
              <div data-testid="project-milestones" className="sr-only">
                {detail.milestones.map((milestone) => (
                  <div key={milestone.id} data-testid="project-milestone">
                    {milestone.title}
                  </div>
                ))}
              </div>
            )}

            <section data-testid="project-now">
              {now.map((task) => (
                <TaskLine key={task.id} task={task} onOpenTask={onOpenTask} />
              ))}
              {next.map((task) => (
                <TaskLine key={task.id} task={task} dimmed onOpenTask={onOpenTask} />
              ))}
            </section>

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
                  <p data-testid="project-criterion" className="px-1 text-sm text-zinc-500">
                    {detail.project.completionCriterion || "No completion criterion yet."}
                  </p>
                  {remaining.map((task) => (
                    <TaskLine key={task.id} task={task} dimmed onOpenTask={onOpenTask} />
                  ))}
                  {done.map((task) => (
                    <TaskLine key={task.id} task={task} dimmed onOpenTask={onOpenTask} />
                  ))}
                  <div data-testid="project-decisions">
                    {detail.decisions.length === 0 ? (
                      <p className="px-1 text-sm text-zinc-500">No decisions yet.</p>
                    ) : (
                      detail.decisions.map((row) => (
                        <p key={row.id} className="px-1 py-2 text-sm">
                          {row.content}
                        </p>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="sr-only">
                  <p data-testid="project-criterion">
                    {detail.project.completionCriterion || "No completion criterion yet."}
                  </p>
                  <div data-testid="project-decisions">
                    {detail.decisions.map((row) => (
                      <p key={row.id}>{row.content}</p>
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
                        ? "ml-auto bg-[var(--ui-primary)] text-[var(--ui-primary-foreground)]"
                        : "border border-[var(--ui-border)] bg-[var(--ui-muted)]"
                    }`}
                  >
                    {message.content}
                  </div>
                ))}
              </section>
            ) : null}
          </div>
        )}
      </div>

      {showThread || (detail?.thread.length ?? 0) > 0 ? (
        <form
          className="flex shrink-0 gap-2 px-3 pt-2 pb-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text || sending) return;
            setSending(true);
            void onSend(text)
              .then(() => setDraft(""))
              .finally(() => setSending(false));
          }}
        >
          <div ref={composerRef} className="min-w-0 flex-1">
            <Textarea
              aria-label="Project message"
              className="min-h-11 flex-1"
              style={{ minHeight: 44 }}
              value={draft}
              onValueChange={setDraft}
              submitShortcut="enter"
              placeholder="Message the project agent"
            />
          </div>
          <Button type="submit" className="min-h-11 min-w-11" style={{ minHeight: 44, minWidth: 44 }}>
            Send
          </Button>
        </form>
      ) : (
        <div ref={composerRef} />
      )}
    </div>
  );
}
