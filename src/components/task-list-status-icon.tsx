import { Icon, type IconName } from "@/components/icons";
import {
  TASK_LIST_STATE_LABELS,
  type TaskListState,
} from "@/lib/task-list-state";

const STATE_ICON: Record<TaskListState, { name: IconName; className: string }> = {
  needs_you: { name: "attention", className: "status-icon c-needs" },
  in_progress: { name: "spinner", className: "status-icon c-running spin" },
  ready_for_review: { name: "git-pull-request", className: "status-icon c-success" },
  todo: { name: "circle", className: "status-icon muted" },
  done: { name: "check-circle", className: "status-icon c-complete" },
  canceled: { name: "x-circle", className: "status-icon muted" },
};

export function TaskListStatusIcon({ state }: { state: TaskListState }) {
  const icon = STATE_ICON[state];
  return (
    <span
      className="task-status"
      title={TASK_LIST_STATE_LABELS[state]}
      data-testid={`task-status-${state}`}
      data-list-state={state}
      data-canceled={state === "canceled" ? "true" : undefined}
    >
      <Icon name={icon.name} size={20} className={icon.className} />
    </span>
  );
}
