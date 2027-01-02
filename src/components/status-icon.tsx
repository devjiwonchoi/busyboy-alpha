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
    return <Icon name="check-circle" size={size} className="text-success" />;
  }
  if (kind === "failed") {
    return <Icon name="x-circle" size={size} className="text-destructive" />;
  }
  if (kind === "stalled") {
    return <Icon name="warning-circle" size={size} className="text-warning" />;
  }
  if (kind === "running") {
    return <Icon name="circle-notch" size={size} className="status-spin text-running" />;
  }
  return <Icon name="pending-fallback" size={size} className="text-muted-foreground" />;
}

export function RowChevron() {
  return (
    <span
      className="ml-auto flex h-icon-sm w-icon-sm shrink-0 items-center justify-center text-muted-foreground opacity-70"
      aria-hidden
    >
      <Icon name="chevron" size={16} />
    </span>
  );
}
