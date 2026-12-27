import {
  normalizeStatus,
  STATUS_LABELS,
  type TaskStatus,
} from "@/lib/task-model";

const PILL_CLASS: Record<TaskStatus, string> = {
  needs_you: "bg-amber-100 text-amber-950",
  in_progress: "bg-sky-100 text-sky-950",
  todo: "bg-zinc-100 text-zinc-700",
  done: "bg-emerald-100 text-emerald-950",
  canceled: "bg-stone-100 text-stone-600",
};

export function StatusPill({ status }: { status: string }) {
  const normalized = normalizeStatus(status);
  return (
    <span
      data-testid="task-status"
      data-status={normalized}
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${PILL_CLASS[normalized]}`}
    >
      {STATUS_LABELS[normalized]}
    </span>
  );
}
