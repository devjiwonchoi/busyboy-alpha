import {
  normalizeStatus,
  STATUS_LABELS,
  type TaskStatus,
} from "@/lib/task-model";

const PILL_CLASS: Record<TaskStatus, string> = {
  needs_you:
    "bg-[var(--ui-muted)] text-[var(--ui-destructive)]",
  in_progress:
    "bg-[var(--ui-muted)] text-[var(--ui-foreground)]",
  ready_for_review:
    "bg-[var(--ui-muted)] text-[var(--ui-foreground)]",
  todo: "border border-[var(--ui-border)] bg-[var(--ui-muted)] text-[var(--ui-muted-foreground)]",
  failed:
    "bg-[var(--ui-muted)] text-[var(--ui-destructive)]",
  done: "bg-[var(--ui-muted)] text-[var(--ui-muted-foreground)]",
  canceled:
    "bg-[var(--ui-muted)] text-[var(--ui-muted-foreground)]",
};

export function StatusPill({
  status,
  testId = "task-status",
}: {
  status: string;
  testId?: string | null;
}) {
  const normalized = normalizeStatus(status);
  return (
    <span
      data-testid={testId ?? undefined}
      data-status={normalized}
      className={`inline-flex shrink-0 items-center rounded-ui-lg px-2 py-1 text-ui-body font-ui-strong ${PILL_CLASS[normalized]}`}
    >
      {STATUS_LABELS[normalized]}
    </span>
  );
}
