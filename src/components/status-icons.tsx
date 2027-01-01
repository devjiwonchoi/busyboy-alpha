export function CheckStatusIcon({
  status,
  size = 36,
}: {
  status: "passed" | "failed" | "pending" | "running" | "human";
  size?: number;
}) {
  if (status === "passed") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="var(--ui-success)" />
        <path
          d="M6.8 12.1l3.5 3.5 7.1-7.3"
          fill="none"
          stroke="var(--ui-background)"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === "failed") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="var(--ui-destructive)" />
        <path
          d="M8.4 8.4l7.2 7.2m0-7.2l-7.2 7.2"
          fill="none"
          stroke="var(--ui-background)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (status === "running") {
    return (
      <svg
        className="busyboy-spin"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" stroke="var(--ui-border)" strokeWidth="3" />
        <path
          d="M12 2a10 10 0 0 1 9.7 12.4"
          stroke="var(--ui-running)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (status === "human" || status === "pending") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="var(--ui-needs)" />
        <circle cx="12" cy="8.5" r="3" fill="var(--ui-background)" />
        <path
          d="M6.5 18.2c.5-5 10.5-5 11 0z"
          fill="var(--ui-background)"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10.6" stroke="var(--ui-muted-foreground)" strokeWidth="2.8" />
    </svg>
  );
}

export function SessionStatusIcon({
  running,
  size = 18,
}: {
  running: boolean;
  size?: number;
}) {
  if (running) {
    return <CheckStatusIcon status="running" size={size} />;
  }
  return <CheckStatusIcon status="passed" size={size} />;
}

export function TerminalIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="4" width="20" height="16" rx="3" fill="currentColor" />
      <path
        d="M7 9.2 10.2 12 7 14.8"
        fill="none"
        stroke="var(--ui-background)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.2 15.2h5"
        fill="none"
        stroke="var(--ui-background)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FileEditIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z"
        fill="currentColor"
      />
      <path d="M14 3.8V8h4.4" fill="none" stroke="var(--ui-background)" strokeWidth="1.4" />
    </svg>
  );
}

export function ImageIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" fill="currentColor" />
      <circle cx="9" cy="10" r="1.6" fill="var(--ui-background)" />
      <path d="M5.5 16.5 10 12l3 3 2.2-2.2 3.3 3.7H5.5Z" fill="var(--ui-background)" />
    </svg>
  );
}

export function FileIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function CommitIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2" fill="currentColor" />
      <path
        d="M3 12h5.2M15.8 12H21"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ExpandIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function GlobeIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path
        d="M2 9h20M2 15h20M12 2c-5.5 6-5.5 16 0 20M12 2c5.5 6 5.5 16 0 20"
        fill="none"
        stroke="var(--ui-background)"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function ChatBubbleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5 3.5h14A3.5 3.5 0 0 1 22.5 7v9A3.5 3.5 0 0 1 19 19.5h-6.2L7 23v-3.5H5A3.5 3.5 0 0 1 1.5 16V7A3.5 3.5 0 0 1 5 3.5Z" />
    </svg>
  );
}

export function CopyIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
        stroke="currentColor"
        strokeWidth="1.8"
      />
    </svg>
  );
}
