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
      className="skip-undo-toast pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
    >
      <div className="pointer-events-auto flex min-h-tap items-center gap-3 rounded-ui-lg bg-foreground px-4 text-ui-body text-background">
        <span>Skipped</span>
        <button
          type="button"
          data-testid="skip-undo"
          className="min-h-tap cursor-pointer font-ui-strong"
          style={{ minHeight: 44 }}
          onClick={onUndo}
        >
          Undo
        </button>
      </div>
    </div>
  );
}
