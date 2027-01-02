export function formatUsd(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  if (amount === 0) return "$0.00";
  const abs = Math.abs(amount);
  if (abs >= 0.01) return `$${amount.toFixed(2)}`;
  if (abs >= 0.0001) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(6)}`;
}

export function formatTokenCount(tokens: number): string {
  const value = Number.isFinite(tokens) ? Math.max(0, Math.round(tokens)) : 0;
  if (value < 1000) return `${value}`;
  const thousands = value / 1000;
  const digits = thousands >= 10 ? 0 : 1;
  return `${thousands.toFixed(digits).replace(/\.0$/, "")}k`;
}

export function formatUsageTableTokens(tokens: number): string {
  const value = Number.isFinite(tokens) ? Math.max(0, Math.round(tokens)) : 0;
  if (value < 1000) return `${value}`;
  const thousands = value / 1000;
  const digits = thousands >= 10 ? 0 : 1;
  return `${thousands.toFixed(digits).replace(/\.0$/, "")}K`;
}

export function formatTaskUsage(costUsd: number, tokensUsed: number): string {
  const tokens = Number.isFinite(tokensUsed) ? Math.max(0, Math.round(tokensUsed)) : 0;
  if (tokens <= 0 && (!Number.isFinite(costUsd) || costUsd === 0)) {
    return "$0.00";
  }
  return `${formatUsd(costUsd)} · ${formatTokenCount(tokens)} tokens`;
}
