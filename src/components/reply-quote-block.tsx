"use client";

import type { ReplyQuote } from "@/lib/reply-quote";

export function ReplyQuoteBlock({ quote }: { quote: ReplyQuote }) {
  return (
    <div
      data-testid="message-quote"
      className="mb-2 rounded-ui-lg border-l-2 border-[var(--ui-primary)] bg-[var(--ui-background)] px-2 py-2 text-ui-body text-[var(--ui-muted-foreground)]"
    >
      <p className="font-ui-strong text-[var(--ui-primary)]">
        {quote.author} · {quote.snippet}
      </p>
      <p className="line-clamp-2 break-words [overflow-wrap:anywhere]">{quote.content}</p>
    </div>
  );
}

export function ReplyChip({
  quote,
  onClear,
}: {
  quote: ReplyQuote;
  onClear: () => void;
}) {
  return (
    <div
      data-testid="reply-chip"
      className="flex min-h-tap items-start gap-2 rounded-ui-lg bg-[var(--ui-muted)] px-3 py-2 text-ui-body text-[var(--ui-foreground)]"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-ui-strong text-[var(--ui-primary)]">
          Replying to {quote.author} · {quote.snippet}
        </p>
        <p className="truncate text-[var(--ui-muted-foreground)]">{quote.content}</p>
      </div>
      <button
        type="button"
        data-testid="reply-chip-clear"
        aria-label="Clear reply"
        className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg text-[var(--ui-muted-foreground)] hover:bg-[var(--ui-border)]"
        style={{ minHeight: 44, minWidth: 44 }}
        onClick={onClear}
      >
        ×
      </button>
    </div>
  );
}
