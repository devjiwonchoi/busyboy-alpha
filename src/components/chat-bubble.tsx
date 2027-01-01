"use client";

import { ReplyQuoteBlock } from "@/components/reply-quote-block";
import type { ReplyQuote } from "@/lib/reply-quote";
import {
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";

const LONG_PRESS_MS = 450;
const SWIPE_PX = 56;

export function ChatBubble({
  align,
  testId,
  pending,
  quote,
  onReply,
  children,
}: {
  align: "start" | "end";
  testId: string;
  pending?: boolean;
  quote?: ReplyQuote | null;
  onReply: () => void;
  children: ReactNode;
}) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const startX = useRef<number | null>(null);
  const startY = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const swiped = useRef(false);

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    startX.current = event.clientX;
    startY.current = event.clientY;
    swiped.current = false;
    clearTimer();
    timer.current = window.setTimeout(() => {
      setActionsOpen(true);
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (startX.current === null || startY.current === null) return;
    const dx = event.clientX - startX.current;
    const dy = event.clientY - startY.current;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimer();
    if (dx >= SWIPE_PX && Math.abs(dy) < 40) {
      swiped.current = true;
      setActionsOpen(true);
    }
  };

  const onPointerUp = () => {
    clearTimer();
    startX.current = null;
    startY.current = null;
  };

  return (
    <div
      className={`group relative flex w-full ${
        align === "end" ? "justify-end" : "justify-start"
      }`}
    >
      <div
        data-testid={testId}
        className={`relative ${
          align === "end"
            ? `max-w-[78%] rounded-[22px] bg-[var(--ui-muted)] px-4 py-2 text-[16px] leading-[1.45] text-[var(--ui-foreground)] ${
                pending ? "opacity-80" : ""
              }`
            : "max-w-[90%] rounded-ui-lg rounded-bl-ui border border-[var(--ui-border)] bg-[var(--ui-muted)] px-4 py-2 text-[16px] leading-[1.45] text-[var(--ui-foreground)]"
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {quote ? <ReplyQuoteBlock quote={quote} /> : null}
        {children}
        <button
          type="button"
          data-testid="message-reply"
          aria-label="Reply"
          title="Reply"
          className={`absolute -top-3 ${
            align === "end" ? "left-0" : "right-0"
          } flex h-8 min-h-8 items-center rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] px-2 text-ui-meta font-ui-strong text-[var(--ui-foreground)] shadow-sm ${
            actionsOpen
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          }`}
          onClick={(event) => {
            event.stopPropagation();
            setActionsOpen(false);
            onReply();
          }}
        >
          Reply
        </button>
      </div>
    </div>
  );
}
