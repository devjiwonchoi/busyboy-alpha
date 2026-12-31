"use client";

import { formatTokenCount, formatUsd } from "@/lib/usage-format";

export type UsageWindowView = {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  calls: number;
};

export type UsageSummaryView = {
  today: UsageWindowView;
  last7Days: UsageWindowView;
  last30Days: UsageWindowView;
  allTime: UsageWindowView;
  byModel: Array<{
    model: string;
    costUsd: number;
    totalTokens: number;
    calls: number;
  }>;
  recentTasks: Array<{
    id: string;
    refNumber: number;
    intention: string;
    tokensUsed: number;
    costUsd: number;
  }>;
};

function WindowCard({
  label,
  window,
  testId,
}: {
  label: string;
  window: UsageWindowView;
  testId: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-11 flex-col gap-1 rounded-2xl bg-[var(--ui-muted)] px-3.5 py-3"
    >
      <span className="text-xs text-[var(--ui-muted-foreground)]">{label}</span>
      <strong className="text-lg font-medium">{formatUsd(window.costUsd)}</strong>
      <span className="text-xs text-[var(--ui-muted-foreground)]">
        {formatTokenCount(window.totalTokens)} tokens · {window.calls} calls
      </span>
    </div>
  );
}

export function UsagePanel({
  summary,
  loading,
  onBack,
}: {
  summary: UsageSummaryView | null;
  loading: boolean;
  onBack: () => void;
}) {
  return (
    <div
      data-testid="usage-panel"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)]"
    >
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button
          type="button"
          data-testid="usage-back"
          className="min-h-11 justify-self-start px-2 text-left"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ Chat
        </button>
        <h1 className="text-center font-medium">Usage</h1>
        <span />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {loading && !summary ? (
          <p className="py-4 text-sm text-[var(--ui-muted-foreground)]">Loading usage…</p>
        ) : null}

        {summary ? (
          <div className="flex flex-col gap-4 py-2">
            <section className="grid grid-cols-2 gap-2">
              <WindowCard label="Today" window={summary.today} testId="usage-today" />
              <WindowCard label="7 days" window={summary.last7Days} testId="usage-7d" />
              <WindowCard label="30 days" window={summary.last30Days} testId="usage-30d" />
              <WindowCard label="All time" window={summary.allTime} testId="usage-all" />
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-[var(--ui-muted-foreground)]">By model</h2>
              {summary.byModel.length === 0 ? (
                <p className="text-sm text-[var(--ui-muted-foreground)]">No model usage yet.</p>
              ) : (
                <ul data-testid="usage-by-model" className="flex flex-col gap-2">
                  {summary.byModel.map((row) => (
                    <li
                      key={row.model}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-[var(--ui-muted)] px-3.5 py-3"
                    >
                      <span className="min-w-0 truncate">{row.model}</span>
                      <span className="shrink-0 text-sm text-[var(--ui-muted-foreground)]">
                        {formatUsd(row.costUsd)} · {formatTokenCount(row.totalTokens)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {summary.recentTasks.length > 0 ? (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-[var(--ui-muted-foreground)]">Recent tasks</h2>
                <ul data-testid="usage-recent-tasks" className="flex flex-col gap-2">
                  {summary.recentTasks.map((task) => (
                    <li
                      key={task.id}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-[var(--ui-muted)] px-3.5 py-3"
                    >
                      <span className="min-w-0 truncate">
                        #{task.refNumber} {task.intention}
                      </span>
                      <span className="shrink-0 text-sm text-[var(--ui-muted-foreground)]">
                        {formatUsd(task.costUsd)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
