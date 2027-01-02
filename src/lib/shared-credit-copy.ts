export const SHARED_CREDIT_SETTINGS_HREF = "/settings#ai-gateway-key";
export const SHARED_CREDIT_SETTINGS_LABEL = "Add your AI Gateway key";
export const DEFAULT_SHARED_CREDIT_CAP_USD = 5;

export function includedCreditAmountLabel(capUsd: number): string {
  if (capUsd === DEFAULT_SHARED_CREDIT_CAP_USD) return "$5";
  if (!Number.isFinite(capUsd) || capUsd <= 0) return "$5";
  return `$${capUsd.toFixed(2).replace(/\.00$/, "")}`;
}

export function sharedCreditCapMessage(capUsd = DEFAULT_SHARED_CREDIT_CAP_USD): string {
  return `You've used your ${includedCreditAmountLabel(capUsd)} of included credit. Add your own AI Gateway key to keep going.`;
}

export const SHARED_CREDIT_CAP_MESSAGE = sharedCreditCapMessage();

export function formatIncludedCreditUsage(spentUsd: number, capUsd: number): string {
  const spent = Number.isFinite(spentUsd) ? Math.max(0, spentUsd) : 0;
  const cap = Number.isFinite(capUsd) ? Math.max(0, capUsd) : DEFAULT_SHARED_CREDIT_CAP_USD;
  return `$${spent.toFixed(2)} of $${cap.toFixed(2)} included credit used`;
}

export function formatIncludedCreditTrail(spentUsd: number, capUsd: number): string {
  const spent = Number.isFinite(spentUsd) ? Math.max(0, spentUsd) : 0;
  const cap = Number.isFinite(capUsd) ? Math.max(0, capUsd) : DEFAULT_SHARED_CREDIT_CAP_USD;
  return `$${spent.toFixed(2)} of $${cap.toFixed(2)}`;
}

export function includedCreditResetCopy(capUsd = DEFAULT_SHARED_CREDIT_CAP_USD): string {
  const cap = Number.isFinite(capUsd) ? Math.max(0, capUsd) : DEFAULT_SHARED_CREDIT_CAP_USD;
  return `Included credit resets monthly. Add your own key to go beyond $${cap.toFixed(2)}.`;
}

export function isSharedCreditCapText(value: string | null | undefined): boolean {
  const text = value?.trim() ?? "";
  return /you've used your \$[\d.]+ of included credit/i.test(text);
}
