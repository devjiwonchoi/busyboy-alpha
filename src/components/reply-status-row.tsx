"use client";

import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";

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
      <article
        className="flex w-full items-start gap-2"
        data-testid="reply-status-row"
        data-reply-state="error"
      >
        <Avatar
          data-testid="reply-status-avatar"
          className="mt-0.5 flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--ui-muted)] text-sm font-medium text-[var(--ui-muted-foreground)]"
          style={{ width: 24, height: 24 }}
        >
          <AvatarFallback>B</AvatarFallback>
        </Avatar>
        <p
          data-testid="chat-bubble-error"
          role="alert"
          className="min-w-0 flex-1 text-sm leading-relaxed text-[var(--ui-destructive)]"
        >
          <span className="font-medium">Error</span>
          <span aria-hidden="true"> · </span>
          {error}
        </p>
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
        className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--ui-muted)] text-sm font-medium text-[var(--ui-muted-foreground)]"
        style={{ width: 24, height: 24 }}
      >
        <AvatarFallback>B</AvatarFallback>
      </Avatar>
      <p
        data-testid="reply-status-text"
        className="reply-status-text min-w-0 text-sm leading-relaxed text-[var(--ui-muted-foreground)]"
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
