"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

function GearIcon() {
  return (
    <svg
      width="21"
      height="21"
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
  );
}

export function AppHeader({
  title,
  pushed,
  pendingCount,
  backHref,
  backLabel,
  backTestId,
  iconOnly = false,
  onMenu,
}: {
  title: string;
  pushed: boolean;
  pendingCount: number;
  backHref?: string;
  backLabel?: string;
  backTestId?: string;
  iconOnly?: boolean;
  onMenu: () => void;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  const menuLabel =
    pendingCount > 0 ? `Open menu, ${pendingCount} needs you` : "Open menu";

  useEffect(() => {
    const blurIfFocused = () => {
      const menu = menuRef.current;
      if (menu && document.activeElement === menu) {
        menu.blur();
      }
    };
    blurIfFocused();
    const frame = window.requestAnimationFrame(blurIfFocused);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <header
      data-testid="app-header"
      className="grid h-14 w-full shrink-0 grid-cols-[minmax(52px,auto)_1fr_52px] items-center bg-[var(--ui-background)] px-3 pt-[env(safe-area-inset-top)] text-[var(--ui-foreground)] md:hidden"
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
        <button
          ref={menuRef}
          type="button"
          data-testid="open-menu"
          aria-label={menuLabel}
          className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border-0 bg-transparent text-[var(--ui-foreground)] shadow-none outline-none hover:bg-[var(--ui-muted)] focus:outline-none focus-visible:outline-none"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={onMenu}
        >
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
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      )}
      <h1
        data-testid="app-header-title"
        className={`truncate text-center text-[17px] font-semibold tracking-tight ${
          title ? "" : "sr-only"
        }`}
      >
        {title || "BusyBoy"}
      </h1>
      {iconOnly ? (
        <Link
          href="/settings"
          data-testid="header-settings"
          aria-label="Settings"
          title="Settings"
          className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ui-foreground)] no-underline hover:bg-[var(--ui-muted)]"
          style={{ minHeight: 44, minWidth: 44 }}
        >
          <GearIcon />
        </Link>
      ) : (
        <span />
      )}
    </header>
  );
}
