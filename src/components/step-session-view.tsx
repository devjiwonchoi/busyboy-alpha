"use client";

import { useEffect, useMemo, useState } from "react";
import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import {
  CommitIcon,
  CopyIcon,
  FileEditIcon,
  FileIcon,
  ImageIcon,
  SessionStatusIcon,
  TerminalIcon,
} from "@/components/status-icons";
import { CLIENT_GET_TIMEOUT_MS, clientFetch } from "@/lib/client-api";
import type { StepSessionEvent, StepSessionThread } from "@/lib/db/schema";
import {
  commandSummary,
  commitHref,
  formatBytes,
  formatSessionClock,
  formatSessionDuration,
  sessionLocationLabel,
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
  const [openCommands, setOpenCommands] = useState<Record<string, boolean>>({});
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

  const artifactsById = useMemo(() => {
    const map = new Map<string, PublicSessionArtifact>();
    for (const artifact of data?.session.artifacts ?? []) map.set(artifact.id, artifact);
    return map;
  }, [data]);

  const events = useMemo(() => {
    if (!data) return [] as StepSessionEvent[];
    return sessionTimeline(data.session.thread, data.session.artifacts);
  }, [data]);

  const taskHref = `/tasks/${encodeURIComponent(taskRouteId)}`;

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
        <PageBackLink href={taskHref} label="Task" testId="session-task-back" />
        <FormError data-testid="session-load-error">{error || "Session not found."}</FormError>
      </div>
    );
  }

  const { session, task } = data;
  const title =
    session.stepTitle ||
    (typeof session.stepIndex === "number" ? task.steps[session.stepIndex] : null) ||
    "Step session";
  const media = session.artifacts.filter(isMedia);
  const files = session.artifacts.filter((artifact) => !isMedia(artifact));
  const started = formatSessionClock(session.startedAt);
  const duration = formatSessionDuration(session.startedAt, session.finishedAt, Boolean(running));
  const resume = session.runnerKind === "local" ? session.resumeCommand : null;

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
    <div
      data-testid="step-session"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block md:px-10">
        <PageBackLink href={taskHref} label="Task" testId="session-task-back-desktop" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-2 md:px-10 md:pt-4">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
          <header>
            <h1 className="flex items-start gap-2.5 text-[28px] leading-8 font-[750] tracking-[-0.03em] md:text-[36px] md:leading-10">
              <span className="mt-1 flex h-8 w-5 items-center justify-center">
                <SessionStatusIcon running={Boolean(running)} size={running ? 20 : 18} />
              </span>
              <span>{title}</span>
            </h1>
            <p className="mt-2.5 text-[15px] leading-5 font-medium">
              {sessionLocationLabel({
                runnerKind: session.runnerKind,
                cli: session.cli,
                running: Boolean(running),
              })}
            </p>
            <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ui-muted-foreground)]">
              Started {started}
              {duration ? ` · ${duration}` : ""}
            </p>
            {resume ? (
              <button
                type="button"
                data-testid="session-resume"
                aria-label="Copy resume command"
                className="mt-2 flex min-h-8 w-full cursor-pointer items-center justify-between gap-2.5 border-0 bg-transparent p-0 text-left text-[var(--ui-foreground)]"
                onClick={() => void copyResume()}
              >
                <code className="font-[family-name:var(--ui-font-mono)] text-[13px] leading-5">
                  {resume}
                </code>
                <span className="flex items-center gap-1.5 text-[13px] text-[var(--ui-muted-foreground)]">
                  <CopyIcon />
                  {copied ? "Copied" : "Copy"}
                </span>
              </button>
            ) : null}
            {copyError ? <FormError data-testid="session-copy-error">{copyError}</FormError> : null}
          </header>

          <section aria-label="Session" className="flex flex-col gap-3" data-testid="session-thread">
            {events.map((event, index) => {
              if (event.type === "message") {
                return (
                  <p key={`message-${index}`} className="text-[15px] leading-[21px]">
                    {event.content}
                  </p>
                );
              }
              if (event.type === "command") {
                const key = `command-${index}`;
                const open = Boolean(openCommands[key]);
                return (
                  <div key={key}>
                    <button
                      type="button"
                      data-testid="session-command"
                      aria-expanded={open}
                      className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left"
                      onClick={() =>
                        setOpenCommands((current) => ({ ...current, [key]: !current[key] }))
                      }
                    >
                      <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden>
                        <TerminalIcon size={16} />
                      </span>
                      <code className="min-w-0 flex-1 truncate font-[family-name:var(--ui-font-mono)] text-[12.5px] font-medium">
                        {event.command}
                      </code>
                      <span aria-hidden className="text-[var(--ui-muted-foreground)]">
                        {open ? "▾" : "›"}
                      </span>
                    </button>
                    {open ? (
                      <pre className="mt-1 pl-8 font-[family-name:var(--ui-font-mono)] text-[12px] leading-[18px] whitespace-pre-wrap text-[var(--ui-muted-foreground)]">
                        {event.output || "No output"}
                      </pre>
                    ) : (
                      <p className="truncate pl-8 text-[12.5px] leading-[18px] text-[var(--ui-muted-foreground)]">
                        {event.exitCode === 0 ? "✓ " : ""}
                        {commandSummary(event.output, event.exitCode)}
                      </p>
                    )}
                  </div>
                );
              }
              if (event.type === "edit") {
                return (
                  <div
                    key={`edit-${index}`}
                    className="flex items-center gap-2.5 text-[13px]"
                  >
                    <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden>
                      <FileEditIcon />
                    </span>
                    <code className="min-w-0 flex-1 truncate font-[family-name:var(--ui-font-mono)] text-[12.5px]">
                      {event.path}
                    </code>
                    {typeof event.additions === "number" || typeof event.deletions === "number" ? (
                      <span className="ml-auto flex gap-1.5 text-[12.5px] font-semibold tabular-nums">
                        {typeof event.additions === "number" ? (
                          <span className="text-[var(--ui-success)]">+{event.additions}</span>
                        ) : null}
                        {typeof event.deletions === "number" ? (
                          <span className="text-[var(--ui-destructive)]">−{event.deletions}</span>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                );
              }
              if (event.type === "artifact") {
                const items = event.artifactIds
                  .map((id) => artifactsById.get(id))
                  .filter((item): item is PublicSessionArtifact => Boolean(item));
                return (
                  <div key={`artifact-${index}`} className="flex items-start gap-3">
                    <span className="mt-1 flex w-5 shrink-0 items-center justify-center" aria-hidden>
                      <ImageIcon />
                    </span>
                    <div className="flex flex-wrap gap-2">
                    {items.map((artifact) => (
                      <button
                        key={artifact.id}
                        type="button"
                        data-testid="session-artifact-thumb"
                        aria-label={`Open ${artifact.name}`}
                        className="h-16 w-24 cursor-pointer overflow-hidden rounded-[7px] border-0 bg-[var(--ui-muted)] p-0"
                        onClick={() => setViewer(artifact)}
                      >
                        {artifact.contentType.startsWith("image/") ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={artifact.href}
                            alt={artifact.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full items-center justify-center text-[12px]">
                            {artifact.name}
                          </span>
                        )}
                      </button>
                    ))}
                    </div>
                  </div>
                );
              }
              if (event.type === "file") {
                const artifact = artifactsById.get(event.artifactId);
                if (!artifact) return null;
                return (
                  <a
                    key={`file-${index}`}
                    href={artifact.href}
                    data-testid="session-file"
                    className="flex items-center gap-3 text-[13.5px] text-[var(--ui-foreground)] no-underline"
                  >
                    <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden>
                      <FileIcon />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{artifact.name}</span>
                    <span className="text-[12.5px] text-[var(--ui-muted-foreground)]">
                      {formatBytes(artifact.size)}
                    </span>
                  </a>
                );
              }
              if (event.type === "commit") {
                const href = commitHref(task.repoFullName, event.sha);
                return (
                  <div key={`commit-${index}`} className="flex items-center gap-3 text-[14px]">
                    <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden>
                      <CommitIcon />
                    </span>
                    {href ? (
                      <a
                        href={href}
                        data-testid="session-commit"
                        className="font-[family-name:var(--ui-font-mono)] font-semibold text-[var(--ui-accent)] underline underline-offset-[3px]"
                      >
                        {shortSha(event.sha)}
                      </a>
                    ) : (
                      <code data-testid="session-commit">{shortSha(event.sha)}</code>
                    )}
                    {event.message ? (
                      <span className="truncate">{event.message}</span>
                    ) : null}
                  </div>
                );
              }
              return null;
            })}
            {running ? (
              <div
                data-testid="session-working"
                role="status"
                className="flex items-center gap-3 text-[15px] leading-[22px] font-semibold"
              >
                <SessionStatusIcon running size={20} />
                <span>Working…</span>
              </div>
            ) : null}
          </section>

          <section data-testid="session-artifacts">
            <div className="mb-2.5 flex items-center justify-between gap-2.5">
              <h2 className="text-[17px] leading-6 font-bold">Artifacts</h2>
              {files[0] ? (
                <a
                  href={files[0].href}
                  className="truncate text-[12.5px] font-medium text-[var(--ui-foreground)] no-underline"
                >
                  {files[0].name} {formatBytes(files[0].size)}
                </a>
              ) : null}
            </div>
            {media.length === 0 && files.length === 0 ? (
              <p className="text-[14px] text-[var(--ui-muted-foreground)]">No artifacts yet.</p>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {media.map((artifact) => (
                  <button
                    key={artifact.id}
                    type="button"
                    aria-label={`Open ${artifact.name}`}
                    className="aspect-[3/2] cursor-pointer overflow-hidden rounded-[7px] border-0 bg-[var(--ui-muted)] p-0"
                    onClick={() => setViewer(artifact)}
                  >
                    {artifact.contentType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={artifact.href}
                        alt={artifact.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full items-center justify-center px-1 text-[11px]">
                        {artifact.name}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {files.length > 1
              ? files.slice(1).map((artifact) => (
                  <a
                    key={artifact.id}
                    href={artifact.href}
                    className="mt-2 flex items-center justify-between text-[13.5px] text-[var(--ui-foreground)] no-underline"
                  >
                    <span>{artifact.name}</span>
                    <span className="text-[var(--ui-muted-foreground)]">
                      {formatBytes(artifact.size)}
                    </span>
                  </a>
                ))
              : null}
          </section>
        </div>
      </div>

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
          <div className="px-6 pb-6">
            <p className="mb-3 text-[17px] font-bold">Artifacts</p>
            <div className="grid grid-cols-2 gap-3">
              {media.map((artifact) => (
                <button
                  key={artifact.id}
                  type="button"
                  className="cursor-pointer border-0 bg-transparent p-0 text-left text-[12px] text-[var(--ui-background)]"
                  onClick={() => setViewer(artifact)}
                >
                  {artifact.contentType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={artifact.href}
                      alt={artifact.name}
                      className="aspect-[3/2] w-full rounded-[7px] object-cover"
                    />
                  ) : null}
                  <span className="mt-1 block">{artifact.name}</span>
                </button>
              ))}
            </div>
            {files.map((artifact) => (
              <a
                key={artifact.id}
                href={artifact.href}
                className="mt-2 flex items-center justify-between text-[14px] text-[var(--ui-background)] no-underline"
              >
                <span>{artifact.name}</span>
                <span>{formatBytes(artifact.size)}</span>
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
