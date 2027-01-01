"use client";

import { useEffect, useMemo, useState } from "react";
import { FormError } from "@/components/form-error";
import {
  ChatBubbleIcon,
  CheckStatusIcon,
  CommitIcon,
  CopyIcon,
  FileEditIcon,
  FileIcon,
  ImageIcon,
  TerminalIcon,
} from "@/components/status-icons";
import {
  SubpageRow,
  SubpageSection,
  SubpageShell,
  SubpageStatus,
} from "@/components/subpage";
import { CLIENT_GET_TIMEOUT_MS, clientFetch } from "@/lib/client-api";
import type { StepSessionEvent, StepSessionThread } from "@/lib/db/schema";
import {
  commitHref,
  formatCheckedTime,
  sessionRunnerMeta,
  sessionStatusWord,
  sessionSummary,
  sessionTimeline,
  shortSha,
  type PublicSessionArtifact,
} from "@/lib/step-session-view";

type SessionPayload = {
  task: {
    id: string;
    refNumber: number;
    steps: string[];
    currentStep: number;
    status: string;
    repoFullName: string | null;
  };
  session: {
    id: string;
    runnerKind: string;
    cli: string | null;
    resumeCommand: string | null;
    thread: StepSessionThread;
    commitSha: string | null;
    commitMessage: string | null;
    status: string;
    stepIndex: number | null;
    stepTitle: string | null;
    startedAt: string;
    finishedAt: string | null;
    artifacts: PublicSessionArtifact[];
  };
};

function isMedia(artifact: PublicSessionArtifact) {
  return (
    artifact.type === "screenshot" ||
    artifact.type === "image" ||
    artifact.type === "video" ||
    artifact.contentType.startsWith("image/") ||
    artifact.contentType.startsWith("video/")
  );
}

export function StepSessionScreen({
  taskRouteId,
  stepId,
}: {
  taskRouteId: string;
  stepId: string;
}) {
  const [data, setData] = useState<SessionPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [viewer, setViewer] = useState<PublicSessionArtifact | null>(null);

  async function load() {
    try {
      const response = await clientFetch(
        `/api/tasks/${encodeURIComponent(taskRouteId)}/steps/${encodeURIComponent(stepId)}`,
        { timeoutMs: CLIENT_GET_TIMEOUT_MS },
      );
      const body = (await response.json().catch(() => null)) as
        | (SessionPayload & { error?: string })
        | null;
      if (!response.ok) {
        setData(null);
        setError(body?.error || "Could not load this session.");
        return;
      }
      setData(body);
      setError(null);
    } catch (caught) {
      setData(null);
      setError(caught instanceof Error ? caught.message : "Could not load this session.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      try {
        const response = await clientFetch(
          `/api/tasks/${encodeURIComponent(taskRouteId)}/steps/${encodeURIComponent(stepId)}`,
          { timeoutMs: CLIENT_GET_TIMEOUT_MS },
        );
        const body = (await response.json().catch(() => null)) as
          | (SessionPayload & { error?: string })
          | null;
        if (cancelled) return;
        if (!response.ok) {
          setData(null);
          setError(body?.error || "Could not load this session.");
          return;
        }
        setData(body);
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setData(null);
        setError(caught instanceof Error ? caught.message : "Could not load this session.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadSession();
    return () => {
      cancelled = true;
    };
  }, [taskRouteId, stepId]);

  const running = data?.session.status === "running";

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void load();
    }, 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, taskRouteId, stepId]);

  const events = useMemo(() => {
    if (!data) return [] as StepSessionEvent[];
    return sessionTimeline(data.session.thread, data.session.artifacts);
  }, [data]);

  if (loading && !data) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] px-5 py-4 text-[var(--ui-foreground)] md:px-10">
        <p className="text-sm text-[var(--ui-muted-foreground)]">Loading session…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        data-testid="session-missing"
        className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] px-5 py-4 text-[var(--ui-foreground)] md:px-10"
      >
        <FormError data-testid="session-load-error">{error || "Session not found."}</FormError>
      </div>
    );
  }

  const { session, task } = data;
  const title =
    session.stepTitle ||
    (typeof session.stepIndex === "number" ? task.steps[session.stepIndex] : null) ||
    "Step session";
  const started = formatCheckedTime(session.startedAt);
  const resume = session.runnerKind === "local" ? session.resumeCommand : null;
  const summary = sessionSummary(events, Boolean(running));
  const activity = events.filter((event) => {
    if (event.type === "artifact" || event.type === "file") return false;
    if (event.type === "message") return Boolean(running) && event.content !== summary;
    return true;
  });
  const artifacts = session.artifacts;

  async function copyResume() {
    if (!resume) return;
    try {
      await navigator.clipboard.writeText(resume);
      setCopied(true);
      setCopyError(null);
    } catch (caught) {
      setCopyError(caught instanceof Error ? caught.message : "Could not copy the resume command.");
    }
  }

  return (
    <>
      <SubpageShell
        testId="step-session"
        title={title}
        backHref={`/tasks/${encodeURIComponent(taskRouteId)}`}
        backTestId="session-task-back-desktop"
        status={
          <SubpageStatus
            tone={running ? "running" : "passed"}
            word={sessionStatusWord(Boolean(running))}
            meta={[started, sessionRunnerMeta(session)].filter(Boolean).join(" · ")}
          />
        }
      >
        <SubpageSection title="Summary">
          {summary ? (
            <SubpageRow
              icon={
                running ? (
                  <CheckStatusIcon status="running" size={20} />
                ) : (
                  <ChatBubbleIcon />
                )
              }
              text={summary}
            />
          ) : (
            <p className="text-[16px] text-[var(--ui-muted-foreground)]">No summary yet.</p>
          )}
        </SubpageSection>

        <SubpageSection title="Activity" testId="session-thread">
          {activity.length === 0 && !running ? (
            <p className="text-[16px] text-[var(--ui-muted-foreground)]">No activity yet.</p>
          ) : (
            activity.map((event, index) => {
              if (event.type === "command") {
                const key = `command-${index}`;
                const open = Boolean(openRows[key]);
                return (
                  <div key={key}>
                    <SubpageRow
                      testId="session-command"
                      icon={<TerminalIcon size={20} />}
                      text={event.command}
                      chevron
                      expanded={open}
                      onClick={() =>
                        setOpenRows((current) => ({ ...current, [key]: !current[key] }))
                      }
                    />
                    {open ? (
                      <pre className="mb-2 ml-8 overflow-x-auto font-[family-name:var(--ui-font-mono)] text-[12.5px] leading-[19px] whitespace-pre-wrap text-[var(--ui-muted-foreground)]">
                        {event.output || "No output"}
                      </pre>
                    ) : null}
                  </div>
                );
              }
              if (event.type === "edit") {
                const key = `edit-${index}`;
                const open = Boolean(openRows[key]);
                return (
                  <div key={key}>
                    <SubpageRow
                      testId="session-edit"
                      icon={<FileEditIcon size={20} />}
                      text={`Edited ${event.path}`}
                      chevron
                      expanded={open}
                      onClick={() =>
                        setOpenRows((current) => ({ ...current, [key]: !current[key] }))
                      }
                    />
                    {open &&
                    (typeof event.additions === "number" || typeof event.deletions === "number") ? (
                      <p className="mb-2 ml-8 text-[13px] font-semibold tabular-nums">
                        {typeof event.additions === "number" ? (
                          <span className="text-[var(--ui-success)]">+{event.additions}</span>
                        ) : null}{" "}
                        {typeof event.deletions === "number" ? (
                          <span className="text-[var(--ui-destructive)]">−{event.deletions}</span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                );
              }
              if (event.type === "commit") {
                const href = commitHref(task.repoFullName, event.sha);
                const label = `${shortSha(event.sha)}${event.message ? ` · ${event.message}` : ""}`;
                return (
                  <SubpageRow
                    key={`commit-${index}`}
                    testId="session-commit"
                    icon={<CommitIcon size={20} />}
                    text={label}
                    href={href ?? undefined}
                    chevron
                  />
                );
              }
              if (event.type === "message") {
                return (
                  <SubpageRow
                    key={`message-${index}`}
                    icon={<CheckStatusIcon status="running" size={20} />}
                    text={event.content}
                  />
                );
              }
              return null;
            })
          )}
          {running ? (
            <div data-testid="session-working" role="status">
              <SubpageRow
                icon={<CheckStatusIcon status="running" size={20} />}
                text="Working…"
              />
            </div>
          ) : null}
        </SubpageSection>

        <SubpageSection title="Artifacts" testId="session-artifacts">
          {artifacts.length === 0 ? (
            <p className="text-[16px] text-[var(--ui-muted-foreground)]">No artifacts yet.</p>
          ) : (
            artifacts.map((artifact) =>
              isMedia(artifact) ? (
                <SubpageRow
                  key={artifact.id}
                  testId="session-artifact-thumb"
                  icon={<ImageIcon size={20} />}
                  text={artifact.name}
                  chevron
                  ariaLabel={`Open ${artifact.name}`}
                  onClick={() => setViewer(artifact)}
                />
              ) : (
                <SubpageRow
                  key={artifact.id}
                  testId="session-file"
                  icon={<FileIcon size={20} />}
                  text={artifact.name}
                  href={artifact.href}
                  chevron
                />
              ),
            )
          )}
        </SubpageSection>

        {resume ? (
          <SubpageSection title="Resume">
            <SubpageRow
              testId="session-resume"
              icon={<TerminalIcon size={20} />}
              text={copied ? "Copied" : resume}
              ariaLabel="Copy resume command"
              trailing={
                <span className="text-[var(--ui-muted-foreground)]">
                  <CopyIcon size={18} />
                </span>
              }
              onClick={() => void copyResume()}
            />
            {copyError ? <FormError data-testid="session-copy-error">{copyError}</FormError> : null}
          </SubpageSection>
        ) : null}
      </SubpageShell>

      {viewer ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={viewer.name}
          data-testid="session-fullscreen"
          className="fixed inset-0 z-30 flex flex-col bg-[var(--ui-foreground)] text-[var(--ui-background)]"
        >
          <header className="flex h-12 items-center justify-between px-3">
            <button
              type="button"
              data-testid="session-fullscreen-close"
              aria-label="Close"
              className="flex h-11 w-11 cursor-pointer items-center justify-center border-0 bg-transparent text-[24px] text-[var(--ui-background)]"
              onClick={() => setViewer(null)}
            >
              ×
            </button>
            <div className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">
              {viewer.name}
            </div>
            <a
              href={viewer.href}
              download={viewer.name}
              aria-label="Download"
              className="flex h-11 w-11 items-center justify-center text-[var(--ui-background)] no-underline"
            >
              ↓
            </a>
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            {viewer.contentType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={viewer.href} alt={viewer.name} className="max-h-full w-full object-contain" />
            ) : (
              <p>{viewer.name}</p>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
