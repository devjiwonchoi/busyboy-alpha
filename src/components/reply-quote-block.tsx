"use client";

import { Icon } from "@/components/icons";
import type { ReplyQuote } from "@/lib/reply-quote";

export function ReplyQuoteBlock({ quote }: { quote: ReplyQuote }) {
  return (
    <div
      data-testid="message-quote"
      className="mb-2 rounded-ui-lg border-l-2 border-primary bg-background px-2 py-2 text-ui-body text-muted-foreground"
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
      className="flex min-h-tap items-start gap-2 rounded-ui-lg bg-muted px-3 py-2 text-ui-body text-foreground"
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
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
