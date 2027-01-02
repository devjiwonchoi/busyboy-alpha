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
    <div className={`msg ${align === "end" ? "msg-user" : "msg-assistant"}`}>
      <div
        data-testid={testId}
        className={`bubble ${align === "end" ? "bubble-user" : "bubble-assistant"} ${
          pending ? "opacity-80" : ""
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {quote ? <ReplyQuoteBlock quote={quote} /> : null}
        {children}
        {actionsOpen ? (
          <button
            type="button"
            data-testid="message-reply"
            aria-label="Reply"
            title="Reply"
            className="reply"
            onClick={(event) => {
              event.stopPropagation();
              setActionsOpen(false);
              onReply();
            }}
          >
            Reply
          </button>
        ) : null}
      </div>
    </div>
  );
}
