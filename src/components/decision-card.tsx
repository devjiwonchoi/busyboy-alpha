"use client";

import { Button } from "@ui-sdk/react/button";
import {
  DECISION_CARD_CLASS,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from "@/components/action-styles";
import { SkipIcon } from "@/components/skip-icon";
import type { ConfirmationDecision } from "@/lib/confirmation-card";
import type { ReactNode } from "react";

export function decidedLabel(decision: ConfirmationDecision): string {
  if (decision === "approve") return "Approved";
  if (decision === "edit") return "Edit requested";
  return "Held";
}

export function DecisionCard({
  testId,
  extraTestIds,
  decidedTestId,
  approveTestId,
  editTestId,
  showActions,
  decision,
  irreversible,
  irreversibleNote,
  error,
  highlighted,
  failed,
  children,
  onApprove,
  onEdit,
  onReply,
  onSkip,
}: {
  testId: string;
  extraTestIds?: Record<string, string | undefined>;
  decidedTestId: string;
  approveTestId: string;
  editTestId: string;
  showActions: boolean;
  decision: ConfirmationDecision | null;
  irreversible?: boolean;
  irreversibleNote?: string;
  error?: string | null;
  highlighted?: boolean;
  failed?: boolean;
  children: ReactNode;
  onApprove: () => void;
  onEdit: () => void;
  onReply?: () => void;
  onSkip?: () => void;
}) {
  return (
    <section
      className={`${DECISION_CARD_CLASS} group relative ${
        highlighted ? "ring-2 ring-[var(--ui-primary)]" : ""
      }`}
      data-testid={testId}
      data-decision-card=""
      data-highlighted={highlighted ? "true" : undefined}
      {...extraTestIds}
    >
      {failed ? <span data-failed-card="" className="sr-only">Failed</span> : null}
      {showActions && onSkip ? (
        <button
          type="button"
          data-testid="decision-skip"
          aria-label="Skip"
          title="Skip"
          className="absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-full text-[var(--ui-muted-foreground)]"
          style={{ minHeight: 44, minWidth: 44 }}
          onClick={onSkip}
        >
          <SkipIcon />
        </button>
      ) : null}
      <div className={showActions && onSkip ? "pr-12" : undefined}>{children}</div>
      {irreversible ? (
        <p
          data-testid="decision-irreversible-note"
          className="text-sm text-[var(--ui-warning)]"
        >
          {irreversibleNote ?? "This can't be undone"}
        </p>
      ) : null}
      {error ? (
        <p
          data-testid="decision-card-error"
          role="alert"
          className="text-sm text-[var(--ui-destructive)]"
        >
          {error}
        </p>
      ) : null}
      {showActions ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className={`${SECONDARY_ACTION_CLASS} flex-1`}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid={editTestId}
            onClick={onEdit}
          >
            Edit
          </Button>
          <Button
            className={`${PRIMARY_ACTION_CLASS} flex-1`}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid={approveTestId}
            onClick={onApprove}
          >
            Approve
          </Button>
        </div>
      ) : decision ? (
        <p
          data-testid={decidedTestId}
          className="text-sm font-medium text-[var(--ui-muted-foreground)]"
        >
          {decidedLabel(decision)}
        </p>
      ) : null}
      {onReply ? (
        <button
          type="button"
          data-testid="message-reply"
          aria-label="Reply"
          title="Reply"
          className="absolute -top-3 right-0 flex h-8 min-h-8 items-center rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] px-2 text-xs font-medium text-[var(--ui-foreground)] opacity-0 shadow-sm group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={onReply}
        >
          Reply
        </button>
      ) : null}
    </section>
  );
}
