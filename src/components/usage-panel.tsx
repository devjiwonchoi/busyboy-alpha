"use client";

import { useEffect, useState } from "react";
import { formatUsd } from "@/lib/usage-format";
import { PageHeader } from "@/ui/shell";
import { ScrollArea } from "@/ui/scroll-area";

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

const TIERS = [
  { id: "light", label: "Light" },
  { id: "standard", label: "Standard" },
  { id: "advanced", label: "Advanced" },
  { id: "frontier", label: "Frontier" },
] as const;

function formatUsageTokens(tokens: number): string {
  const value = Number.isFinite(tokens) ? Math.max(0, Math.round(tokens)) : 0;
  if (value < 1000) return `${value}`;
  const thousands = value / 1000;
  const digits = thousands >= 10 ? 0 : 1;
  return `${thousands.toFixed(digits).replace(/\.0$/, "")}K`;
}

export function UsagePanel({
  summary,
  loading,
  headers,
}: {
  summary: UsageSummaryView | null;
  loading: boolean;
  headers?: Record<string, string>;
}) {
  const [credit, setCredit] = useState<{ spentUsd: number; capUsd: number } | null>(
    null,
  );

  useEffect(() => {
    if (!headers) return;
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/settings", { headers }).catch(() => null);
      if (cancelled || !response?.ok) return;
      const body = (await response.json().catch(() => null)) as {
        sharedCredit?: { spentUsd?: number; capUsd?: number };
      } | null;
      if (!body?.sharedCredit) return;
      setCredit({
        spentUsd: body.sharedCredit.spentUsd ?? 0,
        capUsd: body.sharedCredit.capUsd ?? 5,
      });
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  const rows = summary?.byModel ?? [];
  const totalCalls = rows.reduce((sum, row) => sum + row.calls, 0);
  const totalTokens = rows.reduce((sum, row) => sum + row.totalTokens, 0);
  const totalCost = rows.reduce((sum, row) => sum + row.costUsd, 0);
  const tierCalls = new Map((summary?.autoTiers ?? []).map((row) => [row.tier, row.calls]));
  const spent = credit?.spentUsd ?? summary?.allTime.costUsd ?? 0;
  const cap = credit?.capUsd ?? 5;

  return (
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid="usage-panel">
      <PageHeader
        title="Usage"
        backHref="/settings"
        backLabel="Settings"
        backTestId="usage-back"
      />
      <ScrollArea>
        <div className="column page-pad sections">
          {loading && !summary ? (
            <p className="t-meta muted">Loading usage…</p>
          ) : null}
          {summary ? (
            <>
              <div className="stat-grid">
                <div className="stat" data-testid="usage-today">
                  <span className="t-meta muted">Today</span>
                  <span className="t-body strong num">{formatUsd(summary.today.costUsd)}</span>
                </div>
                <div className="stat" data-testid="usage-7d">
                  <span className="t-meta muted">7 days</span>
                  <span className="t-body strong num">{formatUsd(summary.last7Days.costUsd)}</span>
                </div>
                <div className="stat" data-testid="usage-30d">
                  <span className="t-meta muted">30 days</span>
                  <span className="t-body strong num">{formatUsd(summary.last30Days.costUsd)}</span>
                </div>
                <div className="stat" data-testid="usage-all">
                  <span className="t-meta muted">All time</span>
                  <span className="t-body strong num">{formatUsd(summary.allTime.costUsd)}</span>
                </div>
              </div>
              <section className="section">
                <h2 className="section-title" data-section-header="">By model</h2>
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
                    {rows.map((row) => (
                      <tr key={row.model}>
                        <td>{row.model}</td>
                        <td>{row.calls}</td>
                        <td>{formatUsageTokens(row.totalTokens)}</td>
                        <td>{formatUsd(row.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td>{totalCalls}</td>
                      <td>{formatUsageTokens(totalTokens)}</td>
                      <td>{formatUsd(totalCost)}</td>
                    </tr>
                  </tfoot>
                </table>
              </section>
              <section className="section">
                <h2 className="section-title" data-section-header="">Auto by difficulty</h2>
                <div className="tier-counts" data-testid="usage-auto-tiers">
                  {TIERS.map((tier) => (
                    <div className="stat" key={tier.id}>
                      <span className="t-meta muted">{tier.label}</span>
                      <span className="t-body strong num">{tierCalls.get(tier.id) ?? 0}</span>
                    </div>
                  ))}
                </div>
              </section>
              <p className="t-meta muted">
                Included credit: {formatUsd(spent)} of {formatUsd(cap)} used this month.
              </p>
            </>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}
