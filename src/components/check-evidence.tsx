"use client";

import { useEffect, useMemo, useState } from "react";
import { FormError } from "@/components/form-error";
import {
  CheckStatusIcon,
  FileIcon,
  GlobeIcon,
  ImageIcon,
  TerminalIcon,
} from "@/components/status-icons";
import {
  StickyAction,
  SubpageRow,
  SubpageSection,
  SubpageShell,
  SubpageStatus,
} from "@/components/subpage";
import { CLIENT_GET_TIMEOUT_MS, clientFetch } from "@/lib/client-api";
import { DETAIL_WATCH_POLL_MS } from "@/lib/sse-poll";
import {
  checkStatusLabel,
  evidenceCheckRows,
  howCheckedRows,
  howCheckedTitle,
  type PublicCheckEvidence,
} from "@/lib/task-check-view";
import { formatCheckedTime } from "@/lib/step-session-view";
import { Text } from "@/ui/layout";
import { ExportIcon, XIcon } from "@/ui/icons";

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
    evidence: PublicCheckEvidence[];
    sessionId: string | null;
    stepId: string | null;
    editRequest: string | null;
    updatedAt?: string | null;
    session?: {
      stepTitle: string | null;
    } | null;
  };
};

function howCheckedIcon(
  line: string,
  index: number,
  total: number,
  status: CheckPayload["check"]["status"],
  kind: CheckPayload["check"]["kind"],
) {
  if (status === "passed" && index === total - 1) {
    return <CheckStatusIcon status="passed" size={20} />;
  }
  if (kind === "human" && status !== "passed" && index === total - 1) {
    return <CheckStatusIcon status="human" size={20} />;
  }
  if (/localhost|http|open/i.test(line)) return <GlobeIcon />;
  if (/read|guide|follow/i.test(line)) return <FileIcon size={20} />;
  return <TerminalIcon size={20} />;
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
  const [viewer, setViewer] = useState<PublicCheckEvidence | null>(null);
  const [openLogs, setOpenLogs] = useState<Record<string, boolean>>({});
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
    let cancelled = false;
    const tick = async () => {
      if (cancelled || document.hidden) return;
      const updatedAt = data.check.updatedAt;
      if (!updatedAt) {
        await load();
        return;
      }
      try {
        const response = await clientFetch(
          `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}?updatedAt=${encodeURIComponent(updatedAt)}`,
          { timeoutMs: CLIENT_GET_TIMEOUT_MS },
        );
        const body = (await response.json().catch(() => null)) as
          | (CheckPayload & { unchanged?: boolean; error?: string })
          | null;
        if (cancelled || !response.ok) return;
        if (body?.unchanged) return;
        if (body?.check) {
          setData(body);
          setError(null);
          return;
        }
        await load();
      } catch {
        // Keep the last good payload while a watch poll fails.
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, DETAIL_WATCH_POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.check.status, data?.check.updatedAt, taskRouteId, checkId]);

  const screenshots = useMemo(
    () => data?.check.evidence.filter((item) => item.kind === "screenshot" && item.href) ?? [],
    [data],
  );
  const files = useMemo(
    () => data?.check.evidence.filter((item) => item.kind === "file" && (item.href || item.name)) ?? [],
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
      <SubpageShell
        testId="check-evidence"
        title="Check"
        backHref={taskHref}
        backTestId="check-back"
      >
        <Text variant="meta">Loading check…</Text>
      </SubpageShell>
    );
  }

  if (error || !data) {
    return (
      <SubpageShell
        testId="check-missing"
        title="Check"
        backHref={taskHref}
        backTestId="check-back"
      >
        <FormError data-testid="check-load-error">{error || "Check not found."}</FormError>
      </SubpageShell>
    );
  }

  const { check } = data;
  const time = formatCheckedTime(check.checkedAt);
  const tone =
    check.status === "passed"
      ? "passed"
      : check.status === "failed"
        ? "failed"
        : check.status === "running"
          ? "running"
          : check.kind === "human" || check.status === "changes_requested"
            ? "needs"
            : "pending";
  const word = checkStatusLabel(check.status, check.kind);
  const meta =
    check.status === "running"
      ? null
      : check.kind === "human" && (check.status === "pending" || check.status === "changes_requested")
        ? time
          ? `Requested ${time}`
          : null
        : time;
  const howRows = howCheckedRows(check.howChecked);
  const sessionLabel = check.session?.stepTitle || "Open the session that checked this";
  const showVerify =
    check.kind === "human" &&
    (check.status === "pending" || check.status === "changes_requested");
  const showRetry = check.status === "failed";

  return (
    <>
      <SubpageShell
        testId="check-evidence"
        title={check.text}
        status={<SubpageStatus tone={tone} word={word} meta={meta} />}
        backHref={taskHref}
        backTestId="check-back"
        action={
          showRetry ? (
            <StickyAction
              label="Retry check"
              testId="check-retry"
              disabled={busy}
              onClick={() =>
                void postAction(
                  `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}/retry`,
                )
              }
            />
          ) : showVerify ? (
            <StickyAction
              label="Verify"
              testId="check-approve"
              disabled={busy}
              onClick={() =>
                void postAction(
                  `/api/tasks/${encodeURIComponent(taskRouteId)}/checks/${encodeURIComponent(checkId)}/approve`,
                )
              }
            />
          ) : null
        }
      >
        {check.status === "failed" && check.failure ? (
          <p data-testid="check-failure" className="sr-only">
            {check.failure}
          </p>
        ) : null}
        {check.status === "changes_requested" && check.editRequest ? (
          <Text variant="body">{check.editRequest}</Text>
        ) : null}

        <SubpageSection title={howCheckedTitle()}>
          {howRows.length > 0 ? (
            howRows.map((line, index) => (
              <SubpageRow
                key={line}
                icon={howCheckedIcon(line, index, howRows.length, check.status, check.kind)}
                text={line}
              />
            ))
          ) : (
            <Text variant="meta">No check notes yet.</Text>
          )}
        </SubpageSection>

        <SubpageSection title="Evidence">
          {screenshots.length === 0 && files.length === 0 && outputs.length === 0 && !check.failure ? (
            <Text variant="meta">No evidence yet.</Text>
          ) : (
            <>
              {screenshots.map((shot) => (
                <SubpageRow
                  key={shot.artifactId ?? shot.href}
                  testId="check-screenshot"
                  icon={<ImageIcon size={20} />}
                  text={`Screenshot: ${shot.name ?? "screenshot"}`}
                  chevron
                  ariaLabel="Open screenshot fullscreen"
                  onClick={() => setViewer(shot)}
                />
              ))}
              {files.map((file) => (
                <SubpageRow
                  key={file.artifactId ?? file.name}
                  icon={<FileIcon size={20} />}
                  text={file.name ?? file.caption ?? "File"}
                  href={file.href ?? undefined}
                  chevron
                />
              ))}
              {outputs.map((item, index) => {
                const key = `${item.kind}-${index}`;
                const open = Boolean(openLogs[key]);
                const label = item.kind === "log" || check.status === "failed" ? "Server log" : "Test log";
                return (
                  <div key={key}>
                    <SubpageRow
                      testId={item.kind === "log" || check.status === "failed" ? "check-log" : "check-output"}
                      icon={<FileIcon size={20} />}
                      text={label}
                      chevron
                      expanded={open}
                      onClick={() =>
                        setOpenLogs((current) => ({ ...current, [key]: !current[key] }))
                      }
                    />
                    {open ? (
                      <pre className="mb-ui-2 ml-ui-8 overflow-x-auto font-mono text-ui-meta whitespace-pre-wrap text-muted-foreground">
                        {item.text}
                      </pre>
                    ) : null}
                  </div>
                );
              })}
              {check.status === "failed" && check.failure ? (
                <SubpageRow
                  icon={<CheckStatusIcon status="failed" size={20} />}
                  text={check.failure}
                  tone="failed"
                />
              ) : null}
              {outputs.flatMap((item, itemIndex) =>
                evidenceCheckRows(item.text).map((row, rowIndex) => (
                  <SubpageRow
                    key={`${itemIndex}-${rowIndex}-${row.text}`}
                    icon={
                      <CheckStatusIcon
                        status={row.tone === "failed" ? "failed" : "passed"}
                        size={20}
                      />
                    }
                    text={row.text}
                    tone={row.tone === "failed" ? "failed" : "done"}
                  />
                )),
              )}
            </>
          )}
        </SubpageSection>

        {sessionHref ? (
          <SubpageSection title="Session">
            <SubpageRow
              testId="check-session-link"
              icon={<TerminalIcon size={20} />}
              text={sessionLabel}
              href={sessionHref}
              chevron
            />
          </SubpageSection>
        ) : null}

        {actionError ? (
          <FormError data-testid="check-action-error">{actionError}</FormError>
        ) : null}
      </SubpageShell>

      {viewer?.href ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={viewer.name ?? "Screenshot"}
          data-testid="check-fullscreen"
          className="fixed inset-0 z-30 flex flex-col bg-foreground text-background"
        >
          <header className="column flex h-header items-center justify-between">
            <button
              type="button"
              data-testid="check-fullscreen-close"
              aria-label="Close"
              className="flex h-tap w-tap cursor-pointer items-center justify-center border-0 bg-transparent text-background"
              onClick={() => setViewer(null)}
            >
              <XIcon size={20} />
            </button>
            <Text variant="body" className="min-w-0 flex-1 truncate text-center text-background">
              {viewer.name}
            </Text>
            <a
              href={viewer.href}
              download={viewer.name ?? "screenshot.png"}
              aria-label="Download"
              className="flex h-tap w-tap items-center justify-center text-background no-underline"
            >
              <ExportIcon size={20} />
            </a>
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center px-ui-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={viewer.href}
              alt={viewer.caption ?? viewer.name ?? "Evidence screenshot"}
              className="max-h-full max-w-full object-contain"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
