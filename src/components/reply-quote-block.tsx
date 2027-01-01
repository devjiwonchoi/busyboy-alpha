"use client";

import type { ReplyQuote } from "@/lib/reply-quote";

export function ReplyQuoteBlock({ quote }: { quote: ReplyQuote }) {
  return (
    <div
      data-testid="message-quote"
      className="mb-2 rounded-xl border-l-2 border-[var(--ui-border)] bg-[var(--ui-background)] px-2.5 py-1.5 text-sm text-[var(--ui-muted-foreground)]"
    >
      <p className="font-medium text-[var(--ui-foreground)]">{quote.author}</p>
      <p className="line-clamp-2 break-words [overflow-wrap:anywhere]">{quote.snippet}</p>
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
      className="flex min-h-11 items-center gap-2 rounded-2xl bg-[var(--ui-muted)] px-3 py-1.5 text-sm text-[var(--ui-foreground)]"
    >
      <p className="min-w-0 flex-1 truncate">
        Replying to {quote.author} · {quote.snippet}
      </p>
      <button
        type="button"
        data-testid="reply-chip-clear"
        aria-label="Clear reply"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ui-muted-foreground)] hover:bg-[var(--ui-border)]"
        style={{ minHeight: 44, minWidth: 44 }}
        onClick={onClear}
      >
        ×
      </button>
    </div>
  );
}
