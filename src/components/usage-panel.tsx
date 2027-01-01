"use client";

import { PageBackLink } from "@/components/page-back-link";
import { formatTokenCount, formatUsd } from "@/lib/usage-format";
import { Page, Section, Text } from "@/ui/layout";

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

function WindowStat({
  label,
  window,
  testId,
}: {
  label: string;
  window: UsageWindowView;
  testId: string;
}) {
  return (
    <div data-testid={testId} className="flex min-h-11 flex-col gap-ui-1 py-ui-2">
      <Text variant="meta">{label}</Text>
      <strong className="text-ui-section">{formatUsd(window.costUsd)}</strong>
      <Text variant="meta">
        {formatTokenCount(window.totalTokens)} tokens · {window.calls} calls
      </Text>
    </div>
  );
}

export function UsagePanel({
  summary,
  loading,
}: {
  summary: UsageSummaryView | null;
  loading: boolean;
}) {
  return (
    <Page
      testId="usage-panel"
      header={
        <div className="hidden px-ui-5 pt-ui-6 md:block">
          <PageBackLink href="/settings" label="Settings" testId="usage-settings-back" />
        </div>
      }
      contentClassName="pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      {loading && !summary ? (
        <p className="py-ui-4 text-ui-meta text-muted-foreground">Loading usage…</p>
      ) : null}

      {summary ? (
        <div className="flex flex-col gap-ui-4 py-ui-2">
          <section className="grid grid-cols-2 gap-ui-2">
            <WindowStat label="Today" window={summary.today} testId="usage-today" />
            <WindowStat label="7 days" window={summary.last7Days} testId="usage-7d" />
            <WindowStat label="30 days" window={summary.last30Days} testId="usage-30d" />
            <WindowStat label="All time" window={summary.allTime} testId="usage-all" />
          </section>

          <Section title="By model">
            {summary.byModel.length === 0 ? (
              <Text variant="meta">No model usage yet.</Text>
            ) : (
              <ul data-testid="usage-by-model" className="flex flex-col">
                {summary.byModel.map((row) => (
                  <li
                    key={row.model}
                    className="flex min-h-11 items-center justify-between gap-ui-3 border-b border-border py-ui-2"
                  >
                    <span className="min-w-0 truncate text-ui-body">{row.model}</span>
                    <span className="shrink-0 text-ui-meta text-muted-foreground">
                      {formatUsd(row.costUsd)} · {formatTokenCount(row.totalTokens)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {summary.recentTasks.length > 0 ? (
            <Section title="Recent tasks">
              <ul data-testid="usage-recent-tasks" className="flex flex-col">
                {summary.recentTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex min-h-11 items-center justify-between gap-ui-3 border-b border-border py-ui-2"
                  >
                    <span className="min-w-0 truncate text-ui-body">
                      #{task.refNumber} {task.intention}
                    </span>
                    <span className="shrink-0 text-ui-meta text-muted-foreground">
                      {formatUsd(task.costUsd)}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      ) : null}
    </Page>
  );
}
