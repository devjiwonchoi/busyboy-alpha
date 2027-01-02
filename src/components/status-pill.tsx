import {
  normalizeStatus,
  STATUS_LABELS,
  type TaskStatus,
} from "@/lib/task-model";

const PILL_CLASS: Record<TaskStatus, string> = {
  needs_you:
    "bg-muted text-destructive",
  in_progress:
    "bg-muted text-foreground",
  ready_for_review:
    "bg-muted text-foreground",
  todo: "border border-border bg-muted text-muted-foreground",
  failed:
    "bg-muted text-destructive",
  done: "bg-muted text-muted-foreground",
  canceled:
    "bg-muted text-muted-foreground",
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
