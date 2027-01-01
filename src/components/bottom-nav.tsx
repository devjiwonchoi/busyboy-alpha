"use client";

import { NavLink } from "@/components/nav-link";

function ChatIcon() {
  return (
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
      <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" />
    </svg>
  );
}

function TasksIcon() {
  return (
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
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8.5 12 2.3 2.3 4.7-5" />
    </svg>
  );
}

export function BottomNav({
  view,
  needsYou,
}: {
  view: string;
  needsYou: boolean;
}) {
  const chatSelected = view === "chat";
  const tasksSelected =
    view === "tasks" ||
    view === "detail" ||
    view === "project" ||
    view === "check" ||
    view === "session";

  return (
    <nav
      data-testid="bottom-nav"
      aria-label="Main"
      className="mx-auto flex w-full max-w-[760px] shrink-0 justify-center px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden md:px-10"
    >
      <div className="inline-flex items-center gap-1 rounded-full bg-[var(--ui-muted)] p-1">
        <NavLink
          href="/"
          data-testid="nav-chat"
          aria-label="Chat"
          title="Chat"
          aria-current={chatSelected ? "page" : undefined}
          className={`relative flex h-11 w-11 items-center justify-center rounded-full ${
            chatSelected
              ? "bg-[var(--ui-background)] text-[var(--ui-foreground)]"
              : "text-[var(--ui-muted-foreground)]"
          }`}
          style={{ minHeight: 44, minWidth: 44 }}
        >
          <ChatIcon />
        </NavLink>
        <NavLink
          href="/tasks"
          data-testid="nav-tasks"
          aria-label="Tasks"
          title="Tasks"
          aria-current={tasksSelected ? "page" : undefined}
          className={`relative flex h-11 w-11 items-center justify-center rounded-full ${
            tasksSelected
              ? "bg-[var(--ui-background)] text-[var(--ui-foreground)]"
              : "text-[var(--ui-muted-foreground)]"
          }`}
          style={{ minHeight: 44, minWidth: 44 }}
        >
          <TasksIcon />
          {needsYou ? (
            <span
              data-testid="nav-tasks-needs-you"
              className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--ui-needs)]"
              aria-label="Needs you"
            />
          ) : null}
        </NavLink>
      </div>
    </nav>
  );
}
