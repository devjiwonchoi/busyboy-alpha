import { Icon, type IconSize } from "@/components/icons";

export function CheckStatusIcon({
  status,
  size = 20,
}: {
  status: "passed" | "failed" | "pending" | "running" | "human";
  size?: IconSize;
}) {
  if (status === "passed") {
    return <Icon name="check-circle" size={size} className="text-success" />;
  }
  if (status === "failed") {
    return <Icon name="x-circle" size={size} className="text-destructive" />;
  }
  if (status === "running") {
    return (
      <Icon name="circle-notch" size={size} className="status-spin text-running" />
    );
  }
  if (status === "human" || status === "pending") {
    return <Icon name="human" size={size} className="text-needs" />;
  }
  return <Icon name="pending-fallback" size={size} className="text-muted-foreground" />;
}

export function SessionStatusIcon({
  running,
  size = 20,
}: {
  running: boolean;
  size?: IconSize;
}) {
  if (running) {
    return <CheckStatusIcon status="running" size={size} />;
  }
  return <CheckStatusIcon status="passed" size={size} />;
}

export function TerminalIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="terminal-window" size={size} />;
}

export function FileEditIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="file-edit" size={size} />;
}

export function ImageIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="image" size={size} />;
}

export function FileIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="file-text" size={size} />;
}

export function CommitIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="git-commit" size={size} />;
}

export function ChevronIcon({ size = 16 }: { size?: IconSize }) {
  return <Icon name="chevron" size={size} />;
}

export function GlobeIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="globe" size={size} />;
}

export function ChatBubbleIcon({ size = 20 }: { size?: IconSize }) {
  return <Icon name="chat-filled" size={size} />;
}

export function CopyIcon({ size = 16 }: { size?: IconSize }) {
  return <Icon name="copy" size={size} />;
}
