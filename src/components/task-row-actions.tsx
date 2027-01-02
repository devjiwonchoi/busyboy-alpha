"use client";

import { NavLink } from "@/components/nav-link";
import { Icon } from "@/components/icons";
import { normalizeStatus } from "@/lib/task-model";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function TaskRowActions({
  href,
  testId,
  taskId,
  status,
  section,
  listStatus,
  needsYouKind,
  title,
  children,
  onCancel,
  onDelete,
}: {
  href: string;
  testId: string;
  taskId: string;
  status?: string;
  section?: string;
  listStatus?: string;
  needsYouKind?: string;
  title: string;
  children: ReactNode;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const normalized = status ? normalizeStatus(status) : "";
  const canCancel = normalized !== "done" && normalized !== "canceled";

  useEffect(() => {
    if (!menu) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(null);
    }
    function onPointer(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && moreRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-task-menu]")) return;
      setMenu(null);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [menu]);

  function openFromButton() {
    const rect = moreRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenu({ x: rect.right, y: rect.bottom + 4 });
  }

  return (
    <div
      className="task-item"
      data-status={listStatus ?? status}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <NavLink
        href={href}
        data-testid={testId}
        data-task-id={taskId}
        data-status={status}
        data-section={section}
        data-needs-you-kind={needsYouKind}
        className="task-row"
      >
        {children}
      </NavLink>
      <button
        ref={moreRef}
        type="button"
        className="icon-btn"
        data-testid="task-row-more"
        aria-label={`More actions for ${title}`}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (menu) setMenu(null);
          else openFromButton();
        }}
      >
        <Icon name="dots-three" size={20} />
      </button>
      {menu ? (
        <div
          className="menu"
          data-task-menu=""
          role="menu"
          aria-label="Task actions"
          style={{
            left: Math.max(8, Math.min(menu.x - 160, window.innerWidth - 168)),
            top: Math.max(8, Math.min(menu.y, window.innerHeight - 120)),
          }}
        >
          {canCancel ? (
            <button
              type="button"
              role="menuitem"
              data-testid="task-row-cancel"
              onClick={() => {
                setMenu(null);
                onCancel();
              }}
            >
              <Icon name="x" size={20} className="muted" />
              <span>Cancel</span>
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="danger"
            data-testid="task-row-delete"
            onClick={() => {
              setMenu(null);
              onDelete();
            }}
          >
            <Icon name="x-circle" size={20} />
            <span>Delete</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
