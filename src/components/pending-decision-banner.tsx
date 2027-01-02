"use client";

import { Icon } from "@/components/icons";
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
    <div className="column mt-2 w-full shrink-0">
      <div
        data-testid="pending-decision-banner"
        className="flex min-h-tap w-full items-center gap-2 rounded-ui-lg bg-muted px-4 text-left text-ui-body font-ui-strong text-foreground"
        style={{ minHeight: 44 }}
      >
        <button
          type="button"
          className="flex min-h-tap min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          style={{ minHeight: 44 }}
          onClick={onView}
        >
          <span
            aria-hidden="true"
            className="inline-flex h-icon-lg w-icon-lg shrink-0 items-center justify-center text-needs"
          >
            <Icon name="attention" size={24} />
          </span>
          <span className="min-w-0 flex-1">{label}</span>
          <span className="font-ui-strong text-foreground">View</span>
        </button>
        {onSkip ? (
          <button
            type="button"
            data-testid="pending-decision-skip"
            aria-label="Skip"
            title="Skip"
            className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg text-muted-foreground"
            style={{ minHeight: 44, minWidth: 44 }}
            onClick={onSkip}
          >
            <SkipIcon />
          </button>
        ) : null}
      </div>
    </div>
  );
}
