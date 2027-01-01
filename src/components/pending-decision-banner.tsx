"use client";

export function PendingDecisionBanner({
  count,
  onView,
}: {
  count: number;
  onView: () => void;
}) {
  if (count <= 0) return null;
  const label =
    count === 1 ? "1 decision needs you" : `${count} decisions need you`;
  return (
    <button
      type="button"
      data-testid="pending-decision-banner"
      className="mx-3 mt-1.5 flex min-h-11 w-[calc(100%-1.5rem)] shrink-0 items-center gap-2.5 rounded-xl bg-[var(--ui-muted)] px-3.5 text-left text-[15px] font-medium text-[var(--ui-foreground)]"
      style={{ minHeight: 44 }}
      onClick={onView}
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--ui-destructive)]" aria-hidden />
      <span className="min-w-0 flex-1">{label}</span>
      <span className="font-semibold text-[var(--ui-foreground)]">View</span>
    </button>
  );
}
