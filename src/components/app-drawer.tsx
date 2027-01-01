"use client";

import {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/react/drawer";
import type { NeedsYouItem, ProjectListItem } from "@/components/tasks-list";
import type { ReactNode } from "react";

export type RecentThread = {
  id: string;
  title: string;
};

function statusDotClass(project: ProjectListItem) {
  if ((project.counts?.needsYou ?? 0) > 0) return "bg-amber-500";
  if ((project.workingCount ?? 0) > 0) {
    return "bg-[var(--ui-primary)]";
  }
  return "border border-zinc-400 bg-transparent";
}

function DrawerIcon({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-[var(--ui-foreground)]"
    >
      {children}
    </span>
  );
}

function BusyBoyIcon() {
  return (
    <DrawerIcon>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H12l-4 4v-4H7.5A2.5 2.5 0 0 1 5 12.5Z" />
      </svg>
    </DrawerIcon>
  );
}

function OverviewIcon() {
  return (
    <DrawerIcon>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
      </svg>
    </DrawerIcon>
  );
}

function MemoryIcon() {
  return (
    <DrawerIcon>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 4 8 4-8 4-8-4 8-4Z" />
        <path d="m4 12 8 4 8-4" />
        <path d="m4 16 8 4 8-4" />
      </svg>
    </DrawerIcon>
  );
}

function SettingsIcon() {
  return (
    <DrawerIcon>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3.5v2.2M12 18.3v2.2M4.8 6.8l1.6 1.6M17.6 15.6l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 17.2l1.6-1.6M17.6 8.4l1.6-1.6" />
      </svg>
    </DrawerIcon>
  );
}

function UsageIcon() {
  return (
    <DrawerIcon>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 19V10" />
        <path d="M12 19V5" />
        <path d="M19 19v-7" />
      </svg>
    </DrawerIcon>
  );
}

function AgentAvatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
    >
      {name.trim().charAt(0).toUpperCase() || "A"}
    </span>
  );
}

export function DrawerBody({
  view,
  projects,
  needsYou,
  needsYouCount,
  workingCount,
  recentThreads,
  accountName,
  onBusyBoy,
  onOverview,
  onMemory,
  onSettings,
  onUsage,
  onPending,
  onProject,
  onThread,
  onAccount,
}: {
  view: string;
  projects: ProjectListItem[];
  needsYou: NeedsYouItem[];
  needsYouCount: number;
  workingCount: number;
  recentThreads: RecentThread[];
  accountName: string;
  onBusyBoy: () => void;
  onOverview: () => void;
  onMemory: () => void;
  onSettings: () => void;
  onUsage: () => void;
  onPending: (item: NeedsYouItem) => void;
  onProject: (projectId: string) => void;
  onThread: (thread: RecentThread) => void;
  onAccount: () => void;
}) {
  const pending = needsYou[0] ?? null;
  const initial = accountName.trim().charAt(0).toUpperCase() || "Y";

  return (
    <div
      data-testid="app-drawer"
      className="flex h-full min-h-0 flex-col bg-[var(--ui-muted)] px-3 pb-4 pt-2"
    >
      <div className="flex h-14 shrink-0 items-center px-3 text-[21px] font-semibold tracking-tight">
        Busyboy
      </div>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-0.5">
            <DrawerRow
              testId="drawer-busyboy"
              selected={view === "chat"}
              label="BusyBoy"
              icon={<BusyBoyIcon />}
              onClick={onBusyBoy}
            />
            <DrawerRow
              testId="drawer-overview"
              selected={view === "tasks"}
              label="Overview"
              icon={<OverviewIcon />}
              onClick={onOverview}
            />
            <DrawerRow
              testId="memory-link"
              selected={view === "memory"}
              label="Memory"
              icon={<MemoryIcon />}
              onClick={onMemory}
            />
            <DrawerRow
              testId="settings-link"
              selected={view === "settings" || view === "capabilities"}
              label="Settings"
              icon={<SettingsIcon />}
              onClick={onSettings}
            />
            <DrawerRow
              testId="usage-link"
              selected={view === "usage"}
              label="Usage"
              icon={<UsageIcon />}
              onClick={onUsage}
            />
          </div>

          {pending ? (
            <button
              type="button"
              data-testid="drawer-pending-decision"
              className="mt-3 flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-amber-50 px-3 py-3 text-left text-[15px] font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-100"
              style={{ minHeight: 44 }}
              onClick={() => onPending(pending)}
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{pending.title}</span>
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-700 px-1.5 text-sm font-semibold text-white">
                {needsYou.length}
              </span>
            </button>
          ) : null}

          <section className="mt-6">
            <div className="mb-1 flex items-center justify-between px-3 text-sm font-semibold text-[var(--ui-muted-foreground)]">
              <span>Projects</span>
              <span className="flex items-center gap-1.5 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ui-primary)]" aria-hidden />
                <button
                  type="button"
                  data-testid="working-link"
                  className="min-h-11 text-sm"
                  style={{ minHeight: 44 }}
                  onClick={onOverview}
                >
                  <span data-testid="working-count">{workingCount} working</span>
                  <span aria-hidden="true"> · </span>
                  <span data-testid="needs-you-count">
                    {needsYouCount} Needs You
                  </span>
                </button>
              </span>
            </div>
            <div className="flex flex-col">
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  data-testid="drawer-project"
                  data-project-id={project.id}
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-medium"
                  style={{ minHeight: 44 }}
                  onClick={() => onProject(project.id)}
                >
                  <span
                    aria-hidden
                    className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(project)}`}
                  />
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  <AgentAvatar name={project.agentName ?? "Project agent"} />
                </button>
              ))}
            </div>
          </section>

          {recentThreads.length > 0 ? (
            <section className="mt-6">
              <div className="mb-1 px-3 text-sm font-semibold text-[var(--ui-muted-foreground)]">
                Recent threads
              </div>
              <div className="flex flex-col">
                {recentThreads.map((thread) => (
                  <button
                    key={thread.id}
                    type="button"
                    data-testid="drawer-thread"
                    className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-[15px] text-[var(--ui-foreground)]"
                    style={{ minHeight: 44 }}
                    onClick={() => onThread(thread)}
                  >
                    <span className="truncate">{thread.title}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="drawer-account"
          className="mt-2 flex min-h-[70px] w-full items-center gap-3 border-t border-[var(--ui-border)] px-2.5 pt-2.5 text-left text-base font-semibold"
          onClick={onAccount}
        >
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] text-[15px]">
            {initial}
          </span>
          <span className="min-w-0 flex-1 truncate">{accountName}</span>
          <span aria-hidden className="text-[var(--ui-muted-foreground)]">
            ›
          </span>
        </button>
      </nav>
    </div>
  );
}

function DrawerRow({
  testId,
  selected,
  label,
  icon,
  onClick,
}: {
  testId: string;
  selected: boolean;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-current={selected ? "page" : undefined}
      className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-base ${
        selected ? "bg-[var(--ui-background)] font-semibold" : "font-medium"
      }`}
      style={{ minHeight: 44 }}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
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
      <aside className="hidden h-full w-[330px] shrink-0 border-r border-[var(--ui-border)] md:flex md:flex-col">
        {children}
      </aside>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} side="left">
      <DrawerBackdrop className="bg-black/30" />
      <DrawerContent className="h-full w-[min(330px,86vw)] bg-[var(--ui-muted)] p-0">
        <DrawerTitle className="sr-only">Menu</DrawerTitle>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
