"use client";

export function SkipUndoToast({
  visible,
  onUndo,
}: {
  visible: boolean;
  onUndo: () => void;
}) {
  if (!visible) return null;
  return (
    <div
      data-testid="skip-undo-toast"
      className="pointer-events-none fixed inset-x-0 bottom-[4.75rem] z-50 flex justify-center px-4"
    >
      <div className="pointer-events-auto flex min-h-11 items-center gap-3 rounded-full bg-[var(--ui-foreground)] px-4 text-[15px] text-[var(--ui-background)]">
        <span>Skipped</span>
        <button
          type="button"
          data-testid="skip-undo"
          className="min-h-11 cursor-pointer font-semibold"
          style={{ minHeight: 44 }}
          onClick={onUndo}
        >
          Undo
        </button>
      </div>
    </div>
  );
}
