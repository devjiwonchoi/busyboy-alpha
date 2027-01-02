"use client";

import { Button } from "@ui-sdk/react/button";
import { Icon } from "@/components/icons";
import {
  DECISION_CARD_CLASS,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from "@/components/action-styles";
import type { ConfirmationDecision } from "@/lib/confirmation-card";
import {
  resolveCardOptions,
  type CardOption,
} from "@/lib/card-options";
import { cn } from "@/ui/cn";
import type { ReactNode } from "react";

export function decidedLabel(decision: ConfirmationDecision): string {
  if (decision === "approve") return "Approved";
  if (decision === "edit") return "Edit requested";
  return "Held";
}

function optionTestId(
  option: CardOption,
  approveTestId: string,
  editTestId: string,
  index: number,
): string {
  if (option.value === "approve" || (!option.value && option.recommended)) {
    return approveTestId;
  }
  if (option.value === "edit") return editTestId;
  return `decision-option-${index + 1}`;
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
  options,
  payload,
  children,
  onChoose,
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
  options?: CardOption[];
  payload?: Record<string, unknown> | null;
  children: ReactNode;
  onChoose: (option: CardOption) => void;
  onReply?: () => void;
  onSkip?: () => void;
}) {
  const rows = options && options.length > 0 ? options : resolveCardOptions(payload);
  const recommendedIndex = rows.findIndex((option) => option.recommended);
  return (
    <section
      className={cn(
        DECISION_CARD_CLASS,
        "group relative",
        highlighted ? "ring-2 ring-primary" : null,
      )}
      data-testid={testId}
      data-decision-card=""
      data-highlighted={highlighted ? "true" : undefined}
      {...extraTestIds}
    >
      {failed ? <span data-failed-card="" className="sr-only">Failed</span> : null}
      {children}
      {irreversible ? (
        <p
          data-testid="decision-irreversible-note"
          className="text-ui-body text-warning"
        >
          {irreversibleNote ?? "This can't be undone"}
        </p>
      ) : null}
      {error ? (
        <p
          data-testid="decision-card-error"
          role="alert"
          className="text-ui-body text-destructive"
        >
          {error}
        </p>
      ) : null}
      {showActions ? (
        <div className="flex flex-col gap-2">
          {rows.map((option, index) => {
            const primary = recommendedIndex === -1 ? index === 0 : index === recommendedIndex;
            return (
              <Button
                key={`${option.label}-${index}`}
                className={cn(
                  primary ? PRIMARY_ACTION_CLASS : SECONDARY_ACTION_CLASS,
                  "w-full justify-start",
                )}
                data-testid={optionTestId(option, approveTestId, editTestId, index)}
                data-recommended={primary ? "true" : undefined}
                aria-label={option.label}
                onClick={() => onChoose(option)}
              >
                {`${index + 1}. ${option.label}`}
              </Button>
            );
          })}
          <div className="flex items-center justify-between gap-2">
            {onReply ? (
              <button
                type="button"
                data-testid="decision-reply"
                className="inline-flex min-h-tap min-w-tap items-center gap-1 rounded-ui-lg text-ui-meta text-muted-foreground"
                onClick={onReply}
              >
                <Icon name="arrow-bend-up-left" size={16} />
                Reply
              </button>
            ) : null}
            {onSkip ? (
              <button
                type="button"
                data-testid="decision-skip"
                className="ml-auto inline-flex min-h-tap min-w-tap items-center justify-end rounded-ui-lg text-ui-meta text-muted-foreground"
                onClick={onSkip}
              >
                Skip
              </button>
            ) : null}
          </div>
        </div>
      ) : decision ? (
        <p
          data-testid={decidedTestId}
          className="text-ui-body font-ui-strong text-muted-foreground"
        >
          {decidedLabel(decision)}
        </p>
      ) : null}
    </section>
  );
}
