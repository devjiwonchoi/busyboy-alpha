import {
  normalizeStatus,
  STATUS_LABELS,
  type TaskStatus,
} from "@/lib/task-model";

const PILL_CLASS: Record<TaskStatus, string> = {
  needs_you:
    "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  in_progress:
    "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  ready_for_review:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  todo: "border border-black/8 bg-zinc-100 text-zinc-700 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-300",
  done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  canceled:
    "bg-zinc-100 text-zinc-500 dark:bg-zinc-800/60 dark:text-zinc-500",
};

export function StatusPill({ status }: { status: string }) {
  const normalized = normalizeStatus(status);
  return (
    <span
      data-testid="task-status"
      data-status={normalized}
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-sm font-medium ${PILL_CLASS[normalized]}`}
    >
      {STATUS_LABELS[normalized]}
    </span>
  );
}
