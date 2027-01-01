"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { SkipIcon } from "@/components/skip-icon";
import type { PendingDecisionItem } from "@/lib/pending-decision-items";

function ToneIcon({ tone }: { tone: PendingDecisionItem["tone"] }) {
  if (tone === "failed") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-icon-md w-icon-md shrink-0 items-center justify-center rounded-ui-lg bg-[var(--ui-destructive)] text-[11px] font-ui-strong text-[var(--ui-background)]"
      >
        ×
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-icon-md w-icon-md shrink-0 items-center justify-center rounded-ui-lg bg-[var(--ui-warning)] text-[11px] font-ui-strong text-[var(--ui-background)]"
    >
      !
    </span>
  );
}

function SkipButton({ onSkip }: { onSkip: () => void }) {
  return (
    <button
      type="button"
      data-testid="needs-you-skip"
      aria-label="Skip"
      title="Skip"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ui-muted-foreground)]"
      style={{ minHeight: 44, minWidth: 44 }}
      onClick={(event) => {
        event.stopPropagation();
        onSkip();
      }}
    >
      <SkipIcon />
    </button>
  );
}

export function PinnedNeedsYouStrip({
  items,
  sheetOpen,
  onSheetOpenChange,
  onJump,
  onSkip,
}: {
  items: PendingDecisionItem[];
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  onJump: (messageId: string) => void;
  onSkip?: (item: PendingDecisionItem) => void;
}) {
  if (items.length === 0) return null;
  const single = items.length === 1 ? items[0] : null;

  return (
    <div
      data-testid="pinned-needs-you-strip"
      className="mx-auto w-full max-w-[760px] shrink-0 px-4 md:px-8"
    >
      {single ? (
        <div className="flex min-h-tap w-full items-center gap-1 rounded-ui-lg bg-[var(--ui-muted)] pr-1">
          <button
            type="button"
            data-testid="pinned-needs-you-single"
            className="flex min-h-tap min-w-0 flex-1 items-center gap-2 rounded-ui-lg px-3 text-left text-[15px] font-ui-strong text-[var(--ui-foreground)]"
            style={{ minHeight: 44 }}
            onClick={() => onJump(single.messageId)}
          >
            <ToneIcon tone={single.tone} />
            <span className="min-w-0 flex-1 truncate">{single.label}</span>
            <span aria-hidden="true" className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </button>
          {onSkip ? <SkipButton onSkip={() => onSkip(single)} /> : null}
        </div>
      ) : (
        <Dialog open={sheetOpen} onOpenChange={onSheetOpenChange}>
          <button
            type="button"
            data-testid="pinned-needs-you-multi"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            className="flex min-h-tap w-full items-center gap-2 rounded-ui-lg bg-[var(--ui-muted)] px-3 text-left text-[15px] font-ui-strong text-[var(--ui-foreground)]"
            style={{ minHeight: 44 }}
            onClick={() => onSheetOpenChange(true)}
          >
            <span className="flex items-center -space-x-1">
              {items.slice(0, 3).map((item) => (
                <ToneIcon key={item.messageId} tone={item.tone} />
              ))}
            </span>
            <span className="min-w-0 flex-1 truncate">{items.length} need you</span>
            <span aria-hidden="true" className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </button>
          <DialogBackdrop className="fixed inset-0 bg-[color-mix(in_oklab,var(--ui-foreground)_35%,transparent)]" />
          <DialogContent
            data-testid="pinned-needs-you-sheet"
            className="fixed inset-x-0 bottom-0 z-50 mx-auto flex w-full max-w-[760px] flex-col gap-3 rounded-t-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-[var(--ui-foreground)] shadow-lg"
          >
            <div className="mx-auto h-1 w-8 rounded-ui-lg bg-[var(--ui-border)]" />
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-ui-section font-ui-strong">Needs you</DialogTitle>
              <DialogClose
                aria-label="Close"
                className="flex h-tap w-tap items-center justify-center rounded-ui-lg text-[var(--ui-muted-foreground)]"
                style={{ minHeight: 44, minWidth: 44 }}
              >
                ×
              </DialogClose>
            </div>
            <div className="flex flex-col">
              {items.map((item) => (
                <div
                  key={item.messageId}
                  className="flex min-h-header w-full items-center gap-1 py-2"
                >
                  <button
                    type="button"
                    data-testid="pinned-needs-you-row"
                    className="flex min-h-tap min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => {
                      onSheetOpenChange(false);
                      onJump(item.messageId);
                    }}
                  >
                    <ToneIcon tone={item.tone} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-ui-strong">{item.label}</span>
                      <span className="block truncate text-ui-body text-[var(--ui-muted-foreground)]">
                        {item.taskTitle}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[var(--ui-muted-foreground)]">
                      ›
                    </span>
                  </button>
                  {onSkip ? <SkipButton onSkip={() => onSkip(item)} /> : null}
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
