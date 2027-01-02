"use client";

import { DIFFICULTY_TIER_LABELS, DIFFICULTY_TIERS } from "@/lib/difficulty-models-shared";
import { formatTokenCount, formatUsageTableTokens, formatUsd } from "@/lib/usage-format";
import { Section, Text } from "@/ui/layout";
import { Page, PageHeader } from "@/ui/shell";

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
  autoTiers?: Array<{
    tier: string;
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
    <div data-testid={testId} className="flex min-h-tap flex-col gap-ui-1 py-ui-2">
      <Text variant="meta">{label}</Text>
      <Text variant="section">{formatUsd(window.costUsd)}</Text>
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
  const byModel = summary?.byModel ?? [];
  const byModelTotal = byModel.reduce(
    (total, row) => ({
      calls: total.calls + row.calls,
      totalTokens: total.totalTokens + row.totalTokens,
      costUsd: total.costUsd + row.costUsd,
    }),
    { calls: 0, totalTokens: 0, costUsd: 0 },
  );
  const autoTierCalls = new Map(
    (summary?.autoTiers ?? []).map((row) => [row.tier, row.calls]),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Usage"
        backHref="/settings"
        backLabel="Settings"
        backTestId="usage-back"
      />
    <Page
      testId="usage-panel"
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

          <section className="section">
            <h2 className="section-title">By model</h2>
            <table className="table" data-testid="usage-by-model">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Requests</th>
                  <th scope="col">Tokens</th>
                  <th scope="col">Cost</th>
                </tr>
              </thead>
              <tbody>
                {byModel.map((row) => (
                  <tr key={row.model}>
                    <td>{row.model}</td>
                    <td>{row.calls}</td>
                    <td>{formatUsageTableTokens(row.totalTokens)}</td>
                    <td>{formatUsd(row.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{byModelTotal.calls}</td>
                  <td>{formatUsageTableTokens(byModelTotal.totalTokens)}</td>
                  <td>{formatUsd(byModelTotal.costUsd)}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section className="section">
            <h2 className="section-title">Auto by difficulty</h2>
            <div className="tier-counts" data-testid="usage-auto-tiers">
              {DIFFICULTY_TIERS.map((tier) => (
                <div key={tier} className="stat">
                  <span className="t-meta muted">{DIFFICULTY_TIER_LABELS[tier]}</span>
                  <span className="t-body strong num">{autoTierCalls.get(tier) ?? 0}</span>
                </div>
              ))}
            </div>
          </section>

          {summary.recentTasks.length > 0 ? (
            <Section title="Recent tasks">
              <ul data-testid="usage-recent-tasks" className="flex flex-col">
                {summary.recentTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex min-h-tap items-center justify-between gap-ui-3 py-ui-2"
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
    </div>
  );
}
