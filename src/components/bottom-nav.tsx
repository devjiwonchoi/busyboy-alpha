"use client";

import { NavLink } from "@/components/nav-link";
import { ChatIcon, ListChecksIcon } from "@/ui/icons";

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
    <nav data-testid="bottom-nav" aria-label="Main" className="app-nav">
      <NavLink
        href="/"
        data-testid="nav-chat"
        aria-label="Chat"
        title="Chat"
        aria-current={chatSelected ? "page" : undefined}
        className="nav-item"
      >
        <ChatIcon size={24} />
      </NavLink>
      <NavLink
        href="/tasks"
        data-testid="nav-tasks"
        aria-label="Tasks"
        title="Tasks"
        aria-current={tasksSelected ? "page" : undefined}
        className="nav-item"
      >
        <ListChecksIcon size={24} />
        {needsYou ? (
          <span data-testid="nav-tasks-needs-you" className="nav-badge" aria-label="Needs you" />
        ) : null}
      </NavLink>
    </nav>
  );
}
