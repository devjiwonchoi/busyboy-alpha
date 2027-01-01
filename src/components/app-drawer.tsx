"use client";

import {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/react/drawer";
import { NavLink } from "@/components/nav-link";
import type { ReactNode } from "react";

const NAV_ROW_CLASS =
  "flex min-h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3.5 text-left text-[17px] leading-none no-underline transition-colors hover:bg-[var(--ui-border)]";

export function DrawerBody({
  view,
  needsYou,
  pendingHref,
  pendingCount = 0,
  onNavigate,
  onPendingNavigate,
}: {
  view: string;
  needsYou: boolean;
  pendingHref?: string;
  pendingCount?: number;
  onNavigate?: () => void;
  onPendingNavigate?: () => void;
}) {
  const settingsSelected =
    view === "settings" ||
    view === "capabilities" ||
    view === "memory" ||
    view === "memories" ||
    view === "usage";

  return (
    <div
      data-testid="app-drawer"
      className="flex h-full min-h-0 flex-col bg-[var(--ui-muted)] px-3 pb-5 pt-4 text-[var(--ui-foreground)]"
    >
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-1">
          <NavLink
            href="/"
            data-testid="drawer-chat"
            aria-current={view === "chat" ? "page" : undefined}
            className={`${NAV_ROW_CLASS} ${
              view === "chat"
                ? "bg-[var(--ui-border)] font-medium text-[var(--ui-foreground)]"
                : "font-normal text-[var(--ui-foreground)]"
            }`}
            style={{ minHeight: 44 }}
            onClick={onNavigate}
          >
            Chat
          </NavLink>
          <NavLink
            href="/tasks"
            data-testid="drawer-tasks"
            aria-current={view === "tasks" ? "page" : undefined}
            className={`${NAV_ROW_CLASS} ${
              view === "tasks"
                ? "bg-[var(--ui-border)] font-medium text-[var(--ui-foreground)]"
                : "font-normal text-[var(--ui-foreground)]"
            }`}
            style={{ minHeight: 44 }}
            onClick={onNavigate}
          >
            <span>Tasks</span>
            {needsYou ? (
              <span
                data-testid="drawer-tasks-needs-you"
                className="h-2 w-2 shrink-0 rounded-full bg-[var(--ui-destructive)]"
                aria-label="Needs you"
              />
            ) : null}
          </NavLink>
        </div>

        {pendingCount > 0 && pendingHref ? (
          <NavLink
            href={pendingHref}
            data-testid="drawer-pending-decision"
            className="mt-3 flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl bg-[var(--ui-background)] px-3.5 py-3 text-left text-[15px] font-medium text-[var(--ui-foreground)] hover:bg-[var(--ui-border)]"
            style={{ minHeight: 44 }}
            onClick={() => {
              onPendingNavigate?.();
              onNavigate?.();
            }}
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--ui-destructive)]" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {pendingCount === 1 ? "1 decision needs you" : `${pendingCount} decisions need you`}
            </span>
          </NavLink>
        ) : null}

        <div className="mt-auto pt-4">
          <NavLink
            href="/settings"
            data-testid="settings-link"
            aria-current={settingsSelected ? "page" : undefined}
            className={`${NAV_ROW_CLASS} ${
              settingsSelected
                ? "bg-[var(--ui-border)] font-medium text-[var(--ui-foreground)]"
                : "font-normal text-[var(--ui-foreground)]"
            }`}
            style={{ minHeight: 44 }}
            onClick={onNavigate}
          >
            Settings
          </NavLink>
        </div>
      </nav>
    </div>
  );
}

export function AppDrawer({
  open,
  onOpenChange,
  desktop,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  desktop: boolean;
  children: ReactNode;
}) {
  if (desktop) {
    return (
      <aside className="hidden h-full w-[232px] shrink-0 border-r border-[var(--ui-border)] md:flex md:flex-col">
        {children}
      </aside>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} side="left">
      <DrawerBackdrop className="bg-[var(--ui-overlay)]" />
      <DrawerContent className="h-full w-[min(300px,86vw)] bg-[var(--ui-muted)] p-0">
        <DrawerTitle className="sr-only">Menu</DrawerTitle>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
