"use client";

import Link from "next/link";
import { Icon } from "@/components/icons/icon";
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
  variant = "card",
  primaryFirst = false,
  taskTitle,
  taskHref,
  prompt: promptProp,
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
  variant?: "card" | "action";
  primaryFirst?: boolean;
  taskTitle?: string;
  taskHref?: string;
  prompt?: string;
}) {
  const rows = options && options.length > 0 ? options : resolveCardOptions(payload);
  const recommendedIndex = rows.findIndex((option) => option.recommended);
  const prompt =
    promptProp?.trim() ||
    (typeof payload?.prompt === "string" && payload.prompt.trim()
      ? payload.prompt
      : undefined);
  return (
    <section
      className={cn(
        variant === "action" ? "action-card" : "card",
        highlighted ? "is-highlighted" : null,
      )}
      data-testid={testId}
      data-decision-card=""
      data-highlighted={highlighted ? "true" : undefined}
      {...extraTestIds}
    >
      {failed ? <span data-failed-card="" className="sr-only">Failed</span> : null}
      {variant === "action" && taskTitle ? (
        taskHref ? (
          <Link href={taskHref} className="card-task" data-testid={testId === "recovery-decision-card" ? "recovery-task-link" : "action-card-task"}>
            <Icon name="attention" size={16} className="c-needs" />
            <span className="t-meta muted grow">{taskTitle}</span>
          </Link>
        ) : (
          <div className="card-task">
            <Icon name="attention" size={16} className="c-needs" />
            <span className="t-meta muted grow">{taskTitle}</span>
          </div>
        )
      ) : null}
      {children}
      {irreversible ? (
        <p
          data-testid="decision-irreversible-note"
          className="t-body c-warning"
        >
          {irreversibleNote ?? "This can't be undone"}
        </p>
      ) : null}
      {error ? (
        <p
          data-testid="decision-card-error"
          role="alert"
          className="t-body c-destructive"
        >
          {error}
        </p>
      ) : null}
      {showActions ? (
        <div className="question" role="group" aria-label={prompt}>
          {prompt ? <p className="t-body strong">{prompt}</p> : null}
          <ol className="question-options">
            {rows.map((option, index) => {
              const primary = primaryFirst
                ? recommendedIndex === -1
                  ? index === 0
                  : index === recommendedIndex
                : false;
              return (
                <li key={`${option.label}-${index}`}>
                  <button
                    type="button"
                    className={cn(
                      "btn question-option",
                      primary ? "btn-primary" : "btn-secondary",
                    )}
                    data-testid={optionTestId(option, approveTestId, editTestId, index)}
                    data-recommended={primary ? "true" : undefined}
                    aria-label={option.label}
                    onClick={() => onChoose(option)}
                  >
                    <span>{`${index + 1}. ${option.label}`}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="question-actions">
            {onReply ? (
              <button
                type="button"
                data-testid="decision-reply"
                className="reply"
                onClick={onReply}
              >
                <span>Reply</span>
              </button>
            ) : (
              <span />
            )}
            {onSkip ? (
              <button
                type="button"
                data-testid="decision-skip"
                className="reply reply-skip"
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
          className="t-body strong muted"
        >
          {decidedLabel(decision)}
        </p>
      ) : null}
    </section>
  );
}
