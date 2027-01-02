import { Icon, type IconSize } from "@/components/icons";

export type StatusIconKind = "done" | "running" | "pending" | "stalled" | "failed" | "human" | "canceled";

const KIND_ICON = {
  done: { name: "check-circle", className: "status-icon status-done c-success" },
  canceled: { name: "x-circle", className: "status-icon status-canceled muted" },
  failed: { name: "x-circle", className: "status-icon status-failed c-destructive" },
  stalled: { name: "attention", className: "status-icon status-stalled c-needs" },
  pending: { name: "circle", className: "status-icon status-pending muted" },
  running: { name: "circle-notch", className: "status-icon status-running c-running spin" },
  human: { name: "human", className: "status-icon status-human c-needs" },
} as const;

export function StatusIcon({
  kind,
  size = 20,
}: {
  kind: StatusIconKind;
  size?: IconSize | number;
}) {
  const resolved: IconSize = size === 16 || size === 24 ? size : 20;
  const icon = KIND_ICON[kind];
  return <Icon name={icon.name} size={resolved} className={icon.className} />;
}

export function RowChevron() {
  return (
    <span className="ml-auto flex h-icon-sm w-icon-sm shrink-0 items-center justify-center text-muted-foreground opacity-70" aria-hidden>
      <Icon name="caret-right" size={16} />
    </span>
  );
}
