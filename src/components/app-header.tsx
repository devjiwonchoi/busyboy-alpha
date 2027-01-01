"use client";

import Link from "next/link";

export function AppHeader({
  title,
  pushed,
  backHref,
  backLabel,
  backTestId,
  iconOnly = false,
}: {
  title: string;
  pushed: boolean;
  backHref?: string;
  backLabel?: string;
  backTestId?: string;
  iconOnly?: boolean;
}) {
  return (
    <header
      data-testid="app-header"
      className="grid h-14 w-full shrink-0 grid-cols-[minmax(52px,auto)_1fr_52px] items-center bg-[var(--ui-background)] px-3 pt-[env(safe-area-inset-top)] text-[var(--ui-foreground)]"
    >
      {pushed && backHref ? (
        <Link
          href={backHref}
          data-testid={backTestId ?? "nav-back"}
          aria-label={backLabel ? `Back to ${backLabel}` : "Back"}
          className={`inline-flex min-h-11 cursor-pointer items-center text-[var(--ui-foreground)] no-underline hover:opacity-70 ${
            iconOnly ? "h-11 w-11 justify-center" : "gap-1 pr-2 text-[17px]"
          }`}
          style={{ minHeight: 44, minWidth: iconOnly ? 44 : undefined }}
        >
          {iconOnly ? (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          ) : (
            <>
              <span aria-hidden className="text-[22px] leading-none">
                ‹
              </span>
              {backLabel ?? ""}
            </>
          )}
        </Link>
      ) : (
        <span />
      )}
      <p
        data-testid="app-header-title"
        className={`truncate text-center text-[17px] font-semibold tracking-tight ${
          title ? "" : "sr-only"
        }`}
      >
        {title || "BusyBoy"}
      </p>
      <Link
        href="/settings"
        data-testid="settings-link"
        aria-label="Settings"
        title="Settings"
        className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ui-foreground)] no-underline hover:bg-[var(--ui-muted)]"
        style={{ minHeight: 44, minWidth: 44 }}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </Link>
    </header>
  );
}
