"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export function AppHeader({
  title,
  pushed,
  pendingCount,
  backHref,
  backLabel,
  backTestId,
  onMenu,
}: {
  title: string;
  pushed: boolean;
  pendingCount: number;
  backHref?: string;
  backLabel?: string;
  backTestId?: string;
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
          className="inline-flex min-h-11 cursor-pointer items-center gap-1 pr-2 text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-70"
          style={{ minHeight: 44 }}
        >
          <span aria-hidden className="text-[22px] leading-none">
            ‹
          </span>
          {backLabel ?? ""}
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
          {pendingCount > 0 ? (
            <span
              data-testid="menu-decision-count"
              className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--ui-destructive)] px-1 text-[10px] font-semibold text-white"
            >
              {pendingCount}
            </span>
          ) : null}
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
      <span />
    </header>
  );
}
