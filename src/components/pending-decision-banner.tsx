"use client";

import { SkipIcon } from "@/components/skip-icon";

export function PendingDecisionBanner({
  count,
  onView,
  onSkip,
}: {
  count: number;
  onView: () => void;
  onSkip?: () => void;
}) {
  if (count <= 0) return null;
  const label =
    count === 1 ? "1 decision needs you" : `${count} decisions need you`;
  return (
    <div
      data-testid="pending-decision-banner"
      className="mx-3 mt-2 flex min-h-tap w-[calc(100%-1.5rem)] shrink-0 items-center gap-2 rounded-ui-lg bg-[var(--ui-muted)] px-4 text-left text-[15px] font-ui-strong text-[var(--ui-foreground)]"
      style={{ minHeight: 44 }}
    >
      <button
        type="button"
        className="flex min-h-tap min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        style={{ minHeight: 44 }}
        onClick={onView}
      >
        <span className="h-2 w-2 shrink-0 rounded-ui-lg bg-[var(--ui-destructive)]" aria-hidden />
        <span className="min-w-0 flex-1">{label}</span>
        <span className="font-ui-strong text-[var(--ui-foreground)]">View</span>
      </button>
      {onSkip ? (
        <button
          type="button"
          data-testid="pending-decision-skip"
          aria-label="Skip"
          title="Skip"
          className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg text-[var(--ui-muted-foreground)]"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={onSkip}
        >
          <SkipIcon />
        </button>
      ) : null}
    </div>
  );
}
