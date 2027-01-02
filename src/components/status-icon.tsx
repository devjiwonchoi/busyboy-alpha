import { Icon, type IconSize } from "@/components/icons";

export type StatusIconKind = "done" | "running" | "pending" | "stalled" | "failed";

export function StatusIcon({
  kind,
  size = 16,
}: {
  kind: StatusIconKind;
  size?: IconSize;
}) {
  if (kind === "done") {
    return <Icon name="check-circle" size={size} className="status-icon status-done text-success" />;
  }
  if (kind === "failed") {
    return <Icon name="x-circle" size={size} className="status-icon status-failed text-destructive" />;
  }
  if (kind === "stalled") {
    return <Icon name="warning-circle" size={size} className="status-icon status-stalled text-warning" />;
  }
  if (kind === "running") {
    return (
      <Icon
        name="circle-notch"
        size={size}
        className="status-icon status-running status-spin text-running"
      />
    );
  }
  return (
    <Icon
      name="circle"
      size={size}
      className="status-icon status-pending text-muted-foreground"
    />
  );
}

export function RowChevron() {
  return (
    <span
      className="ml-auto flex h-icon-lg w-icon-lg shrink-0 items-center justify-center text-muted-foreground"
      aria-hidden
    >
      <Icon name="chevron" size={24} />
    </span>
  );
}
