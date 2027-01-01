"use client";

import { useEffect, useRef } from "react";

export function AppHeader({
  title,
  pushed,
  pendingCount,
  right,
  backTestId,
  onMenu,
  onBack,
  onNewChat,
}: {
  title: string;
  pushed: boolean;
  pendingCount: number;
  right?: "new-chat" | "search" | "none";
  backTestId?: string;
  onMenu: () => void;
  onBack: () => void;
  onNewChat: () => void;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  const menuLabel =
    pendingCount > 0
      ? `Open menu, ${pendingCount} needs you`
      : "Open menu";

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
      className="grid h-14 w-full shrink-0 grid-cols-[52px_1fr_52px] items-center border-b border-[var(--ui-border)] bg-[var(--ui-background)] px-3 pt-[env(safe-area-inset-top)]"
    >
      {pushed ? (
        <button
          type="button"
          data-testid={backTestId ?? "nav-back"}
          aria-label="Back"
          className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ui-foreground)] outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-ring-border)]"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={onBack}
        >
          <svg
            width="26"
            height="26"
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
        </button>
      ) : (
        <button
          ref={menuRef}
          type="button"
          data-testid="open-menu"
          aria-label={menuLabel}
          className="relative flex h-11 w-11 items-center justify-center rounded-xl border-0 bg-transparent text-[var(--ui-foreground)] shadow-none outline-none focus:outline-none focus-visible:outline-none md:hidden"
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
              className="absolute top-0.5 right-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#3154d5] px-1 text-sm font-semibold text-white"
            >
              {pendingCount}
            </span>
          ) : null}
        </button>
      )}
      <h1
        data-testid="app-header-title"
        className="truncate text-center text-[17px] font-semibold tracking-tight"
      >
        {title}
      </h1>
      {right === "new-chat" ? (
        <button
          type="button"
          data-testid="new-chat"
          aria-label="New chat"
          className="flex h-11 w-11 items-center justify-center justify-self-end rounded-xl text-[var(--ui-foreground)] outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-ring-border)]"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={onNewChat}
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
            <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
            <path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z" />
          </svg>
        </button>
      ) : right === "search" ? (
        <button
          type="button"
          data-testid="memory-search-button"
          aria-label="Search memory"
          className="flex h-11 w-11 items-center justify-center justify-self-end rounded-xl text-[var(--ui-foreground)] outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-ring-border)]"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={() => {
            document
              .querySelector<HTMLInputElement>('[data-testid="memory-search"]')
              ?.focus();
          }}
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
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>
      ) : (
        <span />
      )}
    </header>
  );
}
