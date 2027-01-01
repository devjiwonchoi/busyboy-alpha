"use client";

import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import { StatusLine } from "@/components/status-line";

export function ReplyStatusRow({
  label,
  searching = false,
  error,
}: {
  label: string;
  searching?: boolean;
  error?: string | null;
}) {
  if (error) {
    return (
      <article data-testid="reply-status-row" data-reply-state="error">
        <StatusLine text={error} error />
      </article>
    );
  }

  return (
    <article
      className="flex w-full items-center gap-2"
      data-testid="reply-status-row"
      data-reply-state="working"
      aria-live="polite"
    >
      <Avatar
        data-testid="reply-status-avatar"
        className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-ui-lg bg-[var(--ui-muted)] text-ui-body font-ui-strong text-[var(--ui-muted-foreground)]"
        style={{ width: 24, height: 24 }}
      >
        <AvatarFallback>B</AvatarFallback>
      </Avatar>
      <p
        data-testid="reply-status-text"
        className="reply-status-text min-w-0 text-ui-body leading-ui-body text-[var(--ui-muted-foreground)]"
      >
        {searching ? (
          <span data-testid="web-search-status">{label}</span>
        ) : (
          label
        )}
      </p>
    </article>
  );
}
