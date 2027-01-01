"use client";

import Link from "next/link";
import { statusLineText } from "@/lib/notifications/copy";

function StatusIcon({ tone }: { tone: "muted" | "error" }) {
  if (tone === "error") {
    return (
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--ui-destructive)] text-[10px] font-semibold text-[var(--ui-background)]"
      >
        !
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ui-muted-foreground)]"
    />
  );
}

export function StatusLine({
  text,
  href,
  eventType,
  error,
  onRetry,
  retrying,
}: {
  text: string;
  href?: string | null;
  eventType?: string | null;
  error?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const line = error ? text : statusLineText(text, eventType);
  return (
    <div
      data-testid={error ? "chat-bubble-error" : "status-line"}
      data-event-type={eventType ?? undefined}
      role={error ? "alert" : "status"}
      className={`flex w-full min-w-0 items-start gap-2 px-1 text-sm leading-relaxed ${
        error
          ? "text-[var(--ui-destructive)]"
          : "text-[var(--ui-muted-foreground)]"
      }`}
    >
      <StatusIcon tone={error ? "error" : "muted"} />
      <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        {error ? (
          <>
            <span className="font-medium">Error</span>
            <span aria-hidden="true"> · </span>
            {line}
          </>
        ) : (
          line
        )}
        {href ? (
          <>
            {" "}
            <Link
              href={href}
              data-testid="status-line-link"
              className="font-medium text-[var(--ui-foreground)] underline"
            >
              Open
            </Link>
          </>
        ) : null}
        {onRetry ? (
          <>
            {" "}
            <button
              type="button"
              data-testid="status-line-retry"
              className="font-medium text-[var(--ui-foreground)] underline"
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
