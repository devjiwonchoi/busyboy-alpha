"use client";

import type { ReplyQuote } from "@/lib/reply-quote";

export function ReplyQuoteBlock({ quote }: { quote: ReplyQuote }) {
  return (
    <div
      data-testid="message-quote"
      className="quote"
    >
      <p className="font-ui-strong text-primary">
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
      className="reply-context"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-ui-strong text-primary">
          Replying to {quote.author} · {quote.snippet}
        </p>
        <p className="truncate text-muted-foreground">{quote.content}</p>
      </div>
      <button
        type="button"
        data-testid="reply-chip-clear"
        aria-label="Clear reply"
        className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg text-muted-foreground hover:bg-border"
        style={{ minHeight: 44, minWidth: 44 }}
        onClick={onClear}
      >
        ×
      </button>
    </div>
  );
}
