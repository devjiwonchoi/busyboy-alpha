"use client";

import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import { CheckStatusIcon, ExpandIcon, TerminalIcon } from "@/components/status-icons";
import { CLIENT_GET_TIMEOUT_MS, clientFetch } from "@/lib/client-api";
import { checkStatusLabel, howCheckedTitle } from "@/lib/task-check-view";
import { formatCheckedTime } from "@/lib/step-session-view";

type EvidenceItem = {
  kind: "screenshot" | "output" | "log" | "file";
  artifactId: string | null;
  sessionId: string | null;
  name: string | null;
  href: string | null;
  contentType: string | null;
  caption: string | null;
  text: string | null;
};

type CheckPayload = {
  task: {
    id: string;
    refNumber: number;
    endState: string;
    repoFullName: string | null;
    status: string;
  };
  check: {
    id: string;
    text: string;
    kind: "human" | "auto";
    status: "pending" | "running" | "passed" | "failed" | "changes_requested";
    checkedAt: string | null;
    howChecked: string | null;
    failure: string | null;
    evidence: EvidenceItem[];
    sessionId: string | null;
    stepId: string | null;
    editRequest: string | null;
  };
};

function outputLines(text: string) {
  return text.split(/\r?\n/);
}

function HowCheckedText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\b(?:pnpm|npm) [a-z0-9:-]+|\blocalhost:\d+)/g);
  return (
    <p className="text-[16px] leading-[23px]">
      {parts.map((part, index) => {
        const code = part.startsWith("`")
          ? part.slice(1, -1)
          : /^(?:pnpm|npm) |^localhost:/.test(part)
            ? part
            : null;
        if (!code) return <span key={`${part}-${index}`}>{part}</span>;
        return (
          <code
            key={`${part}-${index}`}
            className="font-[family-name:var(--ui-font-mono)] text-[14px] font-semibold"
          >
            {code}
          </code>
        );
      })}
    </p>
  );
}

export function CheckEvidence({
  taskRouteId,
  checkId,
}: {
  taskRouteId: string;
  checkId: string;
}) {
  const [data, setData] = useState<CheckPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [viewer, setViewer] = useState<EvidenceItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const response = await clientFetch(
        `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}`,
        { timeoutMs: CLIENT_GET_TIMEOUT_MS },
      );
      const body = (await response.json().catch(() => null)) as
        | (CheckPayload & { error?: string })
        | null;
      if (!response.ok) {
        setData(null);
        setError(body?.error || "Could not load this check.");
        return;
      }
      setData(body);
      setError(null);
    } catch (caught) {
      setData(null);
      setError(caught instanceof Error ? caught.message : "Could not load this check.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadCheck() {
      try {
        const response = await clientFetch(
          `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}`,
          { timeoutMs: CLIENT_GET_TIMEOUT_MS },
        );
        const body = (await response.json().catch(() => null)) as
          | (CheckPayload & { error?: string })
          | null;
        if (cancelled) return;
        if (!response.ok) {
          setData(null);
          setError(body?.error || "Could not load this check.");
          return;
        }
        setData(body);
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setData(null);
        setError(caught instanceof Error ? caught.message : "Could not load this check.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadCheck();
    return () => {
      cancelled = true;
    };
  }, [taskRouteId, checkId]);

  useEffect(() => {
    if (data?.check.status !== "running") return;
    const timer = window.setInterval(() => {
      void load();
    }, 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.check.status, taskRouteId, checkId]);

  const screenshots = useMemo(
    () => data?.check.evidence.filter((item) => item.kind === "screenshot" && item.href) ?? [],
    [data],
  );
  const outputs = useMemo(
    () =>
      data?.check.evidence.filter(
        (item) => (item.kind === "output" || item.kind === "log") && item.text,
      ) ?? [],
    [data],
  );

  async function postAction(path: string, body?: unknown) {
    setBusy(true);
    setActionError(null);
    try {
      const response = await clientFetch(path, {
        method: "POST",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = (await response.json().catch(() => null)) as
        | { check?: CheckPayload["check"]; error?: string }
        | null;
      if (!response.ok) {
        setActionError(payload?.error || "The request failed.");
        return;
      }
      await load();
      setEditing(false);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  }

  const taskHref = `/tasks/${encodeURIComponent(taskRouteId)}`;
  const sessionHref =
    data?.check.stepId != null
      ? `/tasks/${encodeURIComponent(taskRouteId)}/steps/${encodeURIComponent(data.check.stepId)}`
      : data?.check.sessionId
        ? `/tasks/${encodeURIComponent(taskRouteId)}/steps/${encodeURIComponent(data.check.sessionId)}`
        : null;

  if (loading && !data) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] px-5 py-4 text-[var(--ui-foreground)] md:px-10">
        <p className="text-sm text-[var(--ui-muted-foreground)]">Loading check…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        data-testid="check-missing"
        className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] px-5 py-4 text-[var(--ui-foreground)] md:px-10"
      >
        <PageBackLink href={taskHref} label="Task" testId="check-task-back" />
        <FormError data-testid="check-load-error">{error || "Check not found."}</FormError>
      </div>
    );
  }

  const { check } = data;
  const iconStatus =
    check.status === "passed"
      ? "passed"
      : check.status === "failed"
        ? "failed"
        : check.status === "running"
          ? "running"
          : "human";
  const time = formatCheckedTime(check.checkedAt);
  const howLines = (check.howChecked ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div
      data-testid="check-evidence"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block md:px-10">
        <PageBackLink href={taskHref} label="Task" testId="check-task-back-desktop" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-2 md:px-10 md:pt-4">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6">
          <header>
            <h1 className="text-[27px] leading-[32px] font-[750] tracking-[-0.03em] md:text-[36px] md:leading-[42px]">
              {check.text}
            </h1>
            <div className="mt-3 flex items-center gap-2.5" role="status">
              <CheckStatusIcon status={iconStatus} />
              <span
                className={`text-[20px] leading-7 font-bold tracking-[-0.02em] ${
                  check.status === "passed"
                    ? "text-[var(--ui-success)]"
                    : check.status === "failed"
                      ? "text-[var(--ui-destructive)]"
                      : "text-[var(--ui-foreground)]"
                }`}
              >
                {checkStatusLabel(check.status, check.kind)}
              </span>
              {time && check.status !== "running" && check.status !== "pending" ? (
                <span className="text-[16px] font-normal text-[var(--ui-muted-foreground)]">
                  · {time}
                </span>
              ) : null}
            </div>
            {check.status === "failed" && check.failure ? (
              <p data-testid="check-failure" className="mt-2.5 text-[16px] leading-[22px] font-medium">
                {check.failure}
              </p>
            ) : null}
            {check.status === "changes_requested" && check.editRequest ? (
              <p className="mt-2.5 text-[16px] leading-[22px]">{check.editRequest}</p>
            ) : null}
          </header>

          <section>
            <h2 className="mb-2.5 text-[17px] leading-6 font-bold">
              {howCheckedTitle(check.kind, check.status)}
            </h2>
            {howLines.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {howLines.map((line) => (
                  <HowCheckedText key={line} text={line} />
                ))}
              </div>
            ) : (
              <p className="text-[16px] leading-[23px] text-[var(--ui-muted-foreground)]">
                No check notes yet.
              </p>
            )}
          </section>

          <section>
            <h2 className="mb-2.5 text-[17px] leading-6 font-bold">Evidence</h2>
            {screenshots.length === 0 && outputs.length === 0 ? (
              <p className="text-[16px] text-[var(--ui-muted-foreground)]">No evidence yet.</p>
            ) : (
              <div className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] md:items-start md:gap-7">
                <div className="flex flex-col gap-4">
                  {screenshots.map((shot) => (
                    <button
                      key={shot.artifactId ?? shot.href}
                      type="button"
                      data-testid="check-screenshot"
                      aria-label="Open screenshot fullscreen"
                      className="relative block w-full cursor-zoom-in overflow-hidden rounded-[10px] border-0 bg-transparent p-0"
                      onClick={() => setViewer(shot)}
                    >
                      {/* Authenticated artifact route; next/image cannot send session cookies the same way. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={shot.href ?? ""}
                        alt={shot.caption ?? shot.name ?? "Evidence screenshot"}
                        className="block h-auto min-h-40 w-full rounded-[10px] object-cover object-top"
                      />
                      <span className="absolute right-2 bottom-2 flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--ui-foreground)_68%,transparent)] text-[var(--ui-background)]">
                        <ExpandIcon />
                      </span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-col gap-4">
                  {outputs.map((item, index) => {
                    const key = `${item.kind}-${index}`;
                    const open = Boolean(expanded[key]);
                    const lines = outputLines(item.text ?? "");
                    return (
                      <button
                        key={key}
                        type="button"
                        data-testid={item.kind === "log" ? "check-log" : "check-output"}
                        aria-expanded={open}
                        className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left text-[var(--ui-foreground)]"
                        onClick={() =>
                          setExpanded((current) => ({ ...current, [key]: !current[key] }))
                        }
                      >
                        <pre
                          className="m-0 overflow-hidden font-[family-name:var(--ui-font-mono)] text-[12.5px] leading-[19px] whitespace-pre-wrap"
                          style={{ maxHeight: open ? "none" : 76 }}
                        >
                          {lines.map((line, lineIndex) => {
                            const bad = /error|fail|refused|×|exit code 1/i.test(line);
                            const ok = /^✓/.test(line);
                            return (
                              <span
                                key={`${key}-${lineIndex}`}
                                className={
                                  bad
                                    ? "block font-semibold text-[var(--ui-destructive)]"
                                    : ok
                                      ? "block text-[var(--ui-success)]"
                                      : "block"
                                }
                              >
                                {line || " "}
                              </span>
                            );
                          })}
                        </pre>
                        <span className="mt-1 flex items-center gap-1 text-[13px] font-medium text-[var(--ui-muted-foreground)]">
                          {open ? "Show less" : "Show all"}
                          <span aria-hidden>{open ? "▴" : "▾"}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {sessionHref ? (
            <Link
              href={sessionHref}
              data-testid="check-session-link"
              className="flex min-h-10 items-center justify-between gap-3 rounded-lg px-2 py-1 text-[16px] font-semibold text-[var(--ui-foreground)] no-underline hover:bg-[var(--ui-muted)]"
            >
              <span className="flex items-center gap-3">
                <TerminalIcon />
                Open the session that checked this
              </span>
              <span aria-hidden className="text-[var(--ui-muted-foreground)]">
                ›
              </span>
            </Link>
          ) : null}

          {editing ? (
            <form
              className="flex flex-col gap-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                void postAction(
                  `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}/edit`,
                  { text: editText },
                );
              }}
            >
              <label htmlFor="check-edit-text" className="text-[17px] font-bold">
                What should change?
              </label>
              <Textarea
                id="check-edit-text"
                data-testid="check-edit-text"
                required
                value={editText}
                onValueChange={setEditText}
                placeholder="Describe the changes…"
              />
              <Button type="submit" data-testid="check-edit-submit" disabled={busy}>
                Send changes
              </Button>
            </form>
          ) : null}

          {actionError ? (
            <FormError data-testid="check-action-error">{actionError}</FormError>
          ) : null}
        </div>
      </div>

      {check.status === "failed" ? (
        <div className="sticky bottom-0 bg-[var(--ui-background)] px-5 py-3 md:px-10">
          <div className="mx-auto w-full max-w-[760px]">
            <button
              type="button"
              data-testid="check-retry"
              disabled={busy}
              className="flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl border-0 bg-[var(--ui-accent)] text-[16px] font-semibold text-[var(--ui-accent-foreground)]"
              onClick={() =>
                void postAction(
                  `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}/retry`,
                )
              }
            >
              Retry check
            </button>
          </div>
        </div>
      ) : null}

      {check.kind === "human" && (check.status === "pending" || check.status === "changes_requested") ? (
        <div className="sticky bottom-0 bg-[var(--ui-background)] px-5 py-3 md:px-10">
          <div className="mx-auto grid w-full max-w-[760px] grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="check-edit"
              className="flex h-12 cursor-pointer items-center justify-center rounded-2xl border-0 bg-[var(--ui-muted)] text-[16px] font-semibold text-[var(--ui-foreground)]"
              onClick={() => setEditing((current) => !current)}
            >
              Edit
            </button>
            <button
              type="button"
              data-testid="check-approve"
              disabled={busy}
              className="flex h-12 cursor-pointer items-center justify-center rounded-2xl border-0 bg-[var(--ui-accent)] text-[16px] font-semibold text-[var(--ui-accent-foreground)]"
              onClick={() =>
                void postAction(
                  `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}/approve`,
                )
              }
            >
              Approve
            </button>
          </div>
        </div>
      ) : null}

      {viewer?.href ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={viewer.name ?? "Screenshot"}
          data-testid="check-fullscreen"
          className="fixed inset-0 z-30 flex flex-col bg-[var(--ui-foreground)] text-[var(--ui-background)]"
        >
          <header className="flex h-12 items-center justify-between px-3">
            <button
              type="button"
              data-testid="check-fullscreen-close"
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
              download={viewer.name ?? "screenshot.png"}
              aria-label="Download"
              className="flex h-11 w-11 items-center justify-center text-[var(--ui-background)] no-underline"
            >
              ↓
            </a>
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center px-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={viewer.href}
              alt={viewer.caption ?? viewer.name ?? "Evidence screenshot"}
              className="max-h-full max-w-full object-contain"
            />
          </div>
          {viewer.caption ? (
            <p className="px-6 pb-6 text-center text-[15px] font-semibold">{viewer.caption}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
