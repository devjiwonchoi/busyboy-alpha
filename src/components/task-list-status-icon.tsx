import { Icon, type IconName } from "@/components/icons";
import {
  TASK_LIST_STATE_LABELS,
  type TaskListState,
} from "@/lib/task-list-state";

const STATE_ICON: Record<TaskListState, { name: IconName; className: string }> = {
  needs_you: { name: "attention", className: "status-icon c-needs" },
  in_progress: { name: "spinner", className: "status-icon c-running spin" },
  ready_for_review: { name: "git-pull-request", className: "status-icon c-success" },
  done: { name: "check-circle", className: "status-icon c-complete" },
};

export function TaskListStatusIcon({
  state,
  canceled = false,
}: {
  state: TaskListState;
  canceled?: boolean;
}) {
  const icon = STATE_ICON[state];
  const canceledDone = state === "done" && canceled;
  const className = canceledDone ? "status-icon muted" : icon.className;
  const name = canceledDone ? "check-circle-muted" : icon.name;
  return (
    <span
      className="task-status"
      title={canceledDone ? "Done · Canceled" : TASK_LIST_STATE_LABELS[state]}
      data-testid={`task-status-${state}`}
      data-list-state={state}
      data-canceled={canceled && state === "done" ? "true" : undefined}
    >
      <Icon name={name} size={20} className={className} />
    </span>
  );
}
