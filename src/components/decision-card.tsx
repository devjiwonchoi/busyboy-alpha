"use client";

import { Button } from "@ui-sdk/react/button";
import {
  DECISION_CARD_CLASS,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from "@/components/action-styles";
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
  error,
  children,
  onApprove,
  onEdit,
}: {
  testId: string;
  extraTestIds?: Record<string, string | undefined>;
  decidedTestId: string;
  approveTestId: string;
  editTestId: string;
  showActions: boolean;
  decision: ConfirmationDecision | null;
  irreversible?: boolean;
  error?: string | null;
  children: ReactNode;
  onApprove: () => void;
  onEdit: () => void;
}) {
  return (
    <section
      className={DECISION_CARD_CLASS}
      data-testid={testId}
      data-decision-card=""
      {...extraTestIds}
    >
      {children}
      {irreversible ? (
        <p
          data-testid="decision-irreversible-note"
          className="text-sm text-[var(--ui-muted-foreground)]"
        >
          This can&apos;t be undone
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
            className={SECONDARY_ACTION_CLASS}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid={editTestId}
            onClick={onEdit}
          >
            Edit
          </Button>
          <Button
            className={`${PRIMARY_ACTION_CLASS} ml-auto`}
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
    </section>
  );
}
