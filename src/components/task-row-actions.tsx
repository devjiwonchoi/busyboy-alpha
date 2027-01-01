"use client";

import { NavLink } from "@/components/nav-link";
import { useRef, useState, type ReactNode } from "react";

const LONG_PRESS_MS = 550;
const SWIPE_PX = 56;

export function TaskRowActions({
  href,
  testId,
  taskId,
  status,
  section,
  needsYouKind,
  children,
  onCancel,
  onDelete,
}: {
  href: string;
  testId: string;
  taskId: string;
  status?: string;
  section?: string;
  needsYouKind?: string;
  children: ReactNode;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const startX = useRef(0);
  const startY = useRef(0);
  const swiped = useRef(false);
  const timer = useRef<number | null>(null);
  const longPressed = useRef(false);

  function clearTimer() {
    if (timer.current != null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }

  return (
    <div className="relative overflow-hidden">
      <NavLink
        href={href}
        data-testid={testId}
        data-task-id={taskId}
        data-status={status}
        data-section={section}
        data-needs-you-kind={needsYouKind}
        className="tap-row -mx-2 flex min-h-tap items-center gap-2 rounded-ui-lg px-2 py-2 hover:bg-pressed active:bg-pressed"
        onPointerDown={(event) => {
          startX.current = event.clientX;
          startY.current = event.clientY;
          swiped.current = false;
          longPressed.current = false;
          clearTimer();
          timer.current = window.setTimeout(() => {
            longPressed.current = true;
            setOpen(true);
          }, LONG_PRESS_MS);
        }}
        onPointerMove={(event) => {
          const dx = event.clientX - startX.current;
          const dy = event.clientY - startY.current;
          if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimer();
          if (dx < -SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
            swiped.current = true;
            setOpen(true);
          }
        }}
        onPointerUp={() => {
          clearTimer();
        }}
        onPointerCancel={() => {
          clearTimer();
        }}
        onClick={(event) => {
          if (open || swiped.current || longPressed.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {children}
      </NavLink>
      {open ? (
        <div className="mt-1 mb-2 flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="task-row-cancel"
            className="min-h-tap cursor-pointer rounded-ui-lg bg-muted px-3 text-ui-body font-ui-strong text-foreground"
            style={{ minHeight: 44 }}
            onClick={() => {
              setOpen(false);
              onCancel();
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="task-row-delete"
            className="min-h-tap cursor-pointer rounded-ui-lg bg-destructive px-3 text-ui-body font-ui-strong text-background"
            style={{ minHeight: 44 }}
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            Delete
          </button>
        </div>
      ) : null}
    </div>
  );
}
