"use client";

export function AppTabBar({
  active,
  onChat,
  onProjects,
  onMemory,
}: {
  active: "chat" | "projects" | "memory";
  onChat: () => void;
  onProjects: () => void;
  onMemory: () => void;
}) {
  const tabs = [
    { id: "chat" as const, label: "Chat", testId: "tab-chat", onClick: onChat },
    { id: "projects" as const, label: "Projects", testId: "tab-projects", onClick: onProjects },
    { id: "memory" as const, label: "Memory", testId: "tab-memory", onClick: onMemory },
  ];

  return (
    <nav
      data-testid="app-tab-bar"
      className="grid shrink-0 grid-cols-3 border-t border-black/8 bg-[var(--ui-background)] px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] dark:border-white/10"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          data-testid={tab.testId}
          aria-current={active === tab.id ? "page" : undefined}
          className={`min-h-11 text-sm ${
            active === tab.id
              ? "font-medium text-[var(--ui-foreground)]"
              : "text-[var(--ui-muted-foreground)]"
          }`}
          style={{ minHeight: 44 }}
          onClick={tab.onClick}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  );
}
