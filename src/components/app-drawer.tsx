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
  "flex min-h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3.5 text-left text-[17px] leading-none no-underline transition-colors hover:bg-[#ecece8]";

export function DrawerBody({
  view,
  needsYou,
  onNavigate,
}: {
  view: string;
  needsYou: boolean;
  onNavigate?: () => void;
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
      className="flex h-full min-h-0 flex-col bg-[#f7f7f5] px-3 pb-5 pt-4"
    >
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-1">
          <NavLink
            href="/"
            data-testid="drawer-chat"
            aria-current={view === "chat" ? "page" : undefined}
            className={`${NAV_ROW_CLASS} ${
              view === "chat"
                ? "bg-[#ecece8] font-medium text-[#191919]"
                : "font-normal text-[#191919]"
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
                ? "bg-[#ecece8] font-medium text-[#191919]"
                : "font-normal text-[#191919]"
            }`}
            style={{ minHeight: 44 }}
            onClick={onNavigate}
          >
            <span>Tasks</span>
            {needsYou ? (
              <span
                data-testid="drawer-tasks-needs-you"
                className="h-2 w-2 shrink-0 rounded-full bg-[#e08a1e]"
                aria-label="Needs you"
              />
            ) : null}
          </NavLink>
        </div>

        <div className="mt-auto pt-4">
          <NavLink
            href="/settings"
            data-testid="settings-link"
            aria-current={settingsSelected ? "page" : undefined}
            className={`${NAV_ROW_CLASS} ${
              settingsSelected
                ? "bg-[#ecece8] font-medium text-[#191919]"
                : "font-normal text-[#191919]"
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
      <aside className="hidden h-full w-[232px] shrink-0 border-r border-[#ecece8] md:flex md:flex-col">
        {children}
      </aside>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} side="left">
      <DrawerBackdrop className="bg-black/30" />
      <DrawerContent className="h-full w-[min(300px,86vw)] bg-[#f7f7f5] p-0">
        <DrawerTitle className="sr-only">Menu</DrawerTitle>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
