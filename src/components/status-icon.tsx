export type StatusIconKind = "done" | "running" | "pending" | "stalled" | "failed";

export function StatusIcon({
  kind,
  size = 18,
}: {
  kind: StatusIconKind;
  size?: number;
}) {
  const dim = kind === "running" ? Math.max(size, 20) : size;
  return (
    <svg
      className={`status-icon status-${kind}${kind === "running" ? " status-spin" : ""}`}
      width={dim}
      height={dim}
      viewBox={`0 0 ${dim} ${dim}`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {kind === "done" ? (
        <>
          <circle cx={dim / 2} cy={dim / 2} r={dim / 2} fill="var(--ui-success)" />
          <path
            d={`M${dim * 0.28} ${dim * 0.51}l${dim * 0.15} ${dim * 0.15} ${dim * 0.3}-${dim * 0.31}`}
            stroke="var(--ui-background)"
            strokeWidth="2.2"
          />
        </>
      ) : null}
      {kind === "failed" ? (
        <>
          <circle cx={dim / 2} cy={dim / 2} r={dim / 2} fill="var(--ui-destructive)" />
          <path
            d={`M${dim * 0.35} ${dim * 0.35}l${dim * 0.3} ${dim * 0.3}m0-${dim * 0.3}l-${dim * 0.3} ${dim * 0.3}`}
            stroke="var(--ui-background)"
            strokeWidth="2.2"
          />
        </>
      ) : null}
      {kind === "stalled" ? (
        <>
          <circle cx={dim / 2} cy={dim / 2} r={dim / 2} fill="var(--ui-warning)" />
          <rect
            x={dim * 0.32}
            y={dim * 0.29}
            width={dim * 0.13}
            height={dim * 0.42}
            rx={dim * 0.06}
            fill="var(--ui-background)"
          />
          <rect
            x={dim * 0.55}
            y={dim * 0.29}
            width={dim * 0.13}
            height={dim * 0.42}
            rx={dim * 0.06}
            fill="var(--ui-background)"
          />
        </>
      ) : null}
      {kind === "pending" ? (
        <circle
          cx={dim / 2}
          cy={dim / 2}
          r={dim / 2 - 1.5}
          stroke="var(--ui-muted-foreground)"
          strokeWidth="2"
        />
      ) : null}
      {kind === "running" ? (
        <>
          <circle
            cx={dim / 2}
            cy={dim / 2}
            r={dim / 2 - 1.75}
            stroke="color-mix(in srgb, var(--ui-running) 18%, transparent)"
            strokeWidth="2.5"
          />
          <path
            d={`M${dim / 2} 1.75A${dim / 2 - 1.75} ${dim / 2 - 1.75} 0 0 1 ${dim - 2.13} ${dim * 0.64}`}
            stroke="var(--ui-running)"
            strokeWidth="3"
          />
        </>
      ) : null}
    </svg>
  );
}

export function RowChevron() {
  return (
    <span className="ml-auto flex h-icon-sm w-icon-sm shrink-0 items-center justify-center text-[var(--ui-muted-foreground)] opacity-70" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m9 5 7 7-7 7" />
      </svg>
    </span>
  );
}
