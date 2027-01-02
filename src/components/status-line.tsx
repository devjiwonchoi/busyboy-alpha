"use client";

import Link from "next/link";
import {
  statusLineLinkLabel,
  statusLineTitle,
  statusLineTone,
  type StatusLineTone,
} from "@/lib/notifications/copy";
import { safeChatHref } from "@/lib/public-http-url";

function StatusIcon({
  tone,
  recovering,
}: {
  tone: StatusLineTone;
  recovering?: boolean;
}) {
  if (recovering) {
    return (
      <span
        aria-hidden="true"
        className="mt-1 inline-flex h-icon-sm w-icon-sm shrink-0 animate-spin rounded-ui-lg border-2 border-border border-t-primary"
      />
    );
  }
  const color =
    tone === "error"
      ? "bg-destructive"
      : tone === "warning"
        ? "bg-warning"
        : tone === "info"
          ? "bg-primary"
          : tone === "success"
            ? "bg-success"
            : "bg-muted-foreground";
  return (
    <span
      aria-hidden="true"
      className={`mt-2 h-2 w-2 shrink-0 rounded-ui-lg ${color}`}
    />
  );
}

export function StatusLine({
  text,
  href,
  eventType,
  refNumber,
  error,
  recovering,
  onRetry,
  retrying,
}: {
  text: string;
  href?: string | null;
  eventType?: string | null;
  refNumber?: number | null;
  error?: boolean;
  recovering?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const tone = statusLineTone(eventType, error);
  const title = recovering ? text : statusLineTitle(text, eventType);
  const safeHref = safeChatHref(href);
  const linkLabel = statusLineLinkLabel({ href: safeHref, eventType, refNumber });
  const internal = Boolean(safeHref && safeHref.startsWith("/"));
  return (
    <div
      data-testid={error ? "chat-bubble-error" : recovering ? "recovering-status" : "status-line"}
      data-event-type={eventType ?? undefined}
      role={error ? "alert" : "status"}
      className={`flex w-full min-w-0 items-start gap-2 px-1 text-ui-body leading-ui-body ${
        error
          ? "text-destructive"
          : "text-muted-foreground"
      }`}
    >
      <StatusIcon tone={tone} recovering={recovering} />
      <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        {error ? (
          <>
            <span className="font-ui-strong">Error</span>
            <span aria-hidden="true"> · </span>
            {text}
          </>
        ) : (
          title
        )}
        {safeHref && linkLabel && !onRetry ? (
          <>
            <span aria-hidden="true"> · </span>
            {internal ? (
              <Link
                href={safeHref}
                data-testid="status-line-link"
                className="font-ui-strong text-primary"
              >
                {linkLabel}
              </Link>
            ) : (
              <a
                href={safeHref}
                data-testid="status-line-link"
                className="font-ui-strong text-primary"
                target="_blank"
                rel="noopener noreferrer"
              >
                {linkLabel}
              </a>
            )}
          </>
        ) : null}
        {onRetry ? (
          <>
            <span aria-hidden="true"> · </span>
            <button
              type="button"
              data-testid="status-line-retry"
              className="font-ui-strong text-primary"
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? "Retrying…" : "Retry"}
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}
