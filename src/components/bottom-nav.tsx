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
      <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H12l-4 3.5V15H7.5A2.5 2.5 0 0 1 5 12.5z" />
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
      <path d="M9 7h11M9 12h11M9 17h11" />
      <path d="M4.5 7.2 5.6 8.3 7.6 6" />
      <path d="M4.5 12.2 5.6 13.3 7.6 11" />
      <path d="M4.5 17.2 5.6 18.3 7.6 16" />
    </svg>
  );
}

export function BottomNav({
  view,
  needsYou,
  hidden,
}: {
  view: string;
  needsYou: boolean;
  hidden?: boolean;
}) {
  if (hidden) return null;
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
      className="mx-auto flex w-full max-w-[760px] shrink-0 justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 md:px-10"
    >
      <div className="inline-flex items-center gap-1 rounded-full border border-[var(--ui-border)] bg-[var(--ui-muted)] p-1">
        <NavLink
          href="/"
          data-testid="nav-chat"
          aria-label="Chat"
          title="Chat"
          aria-current={chatSelected ? "page" : undefined}
          className={`relative flex h-11 w-11 items-center justify-center rounded-full ${
            chatSelected
              ? "bg-[var(--ui-background)] text-[var(--ui-foreground)] shadow-sm"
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
              ? "bg-[var(--ui-background)] text-[var(--ui-foreground)] shadow-sm"
              : "text-[var(--ui-muted-foreground)]"
          }`}
          style={{ minHeight: 44, minWidth: 44 }}
        >
          <TasksIcon />
          {needsYou ? (
            <span
              data-testid="nav-tasks-needs-you"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--ui-warning)]"
              aria-label="Needs you"
            />
          ) : null}
        </NavLink>
      </div>
    </nav>
  );
}
