import {
  CaretRightIcon,
  ChatIcon,
  CheckCircleIcon,
  CircleIcon,
  CircleNotchIcon,
  CopyIcon as PhosphorCopyIcon,
  FileIcon as PhosphorFileIcon,
  GitCommitIcon,
  GlobeIcon as PhosphorGlobeIcon,
  ImageIcon as PhosphorImageIcon,
  PencilSimpleIcon,
  TerminalIcon as PhosphorTerminalIcon,
  UserCircleIcon,
  XCircleIcon,
  type IconSize,
} from "@/ui/icons";

export function CheckStatusIcon({
  status,
  size = 20,
}: {
  status: "passed" | "failed" | "pending" | "running" | "human";
  size?: IconSize;
}) {
  if (status === "passed") {
    return <CheckCircleIcon size={size} className="text-[var(--ui-success)]" />;
  }
  if (status === "failed") {
    return <XCircleIcon size={size} className="text-[var(--ui-destructive)]" />;
  }
  if (status === "running") {
    return (
      <CircleNotchIcon size={size} className="status-spin text-[var(--ui-running)]" />
    );
  }
  if (status === "human" || status === "pending") {
    return <UserCircleIcon size={size} className="text-[var(--ui-needs)]" />;
  }
  return <CircleIcon size={size} className="text-muted-foreground" />;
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
  return <PhosphorTerminalIcon size={size} />;
}

export function FileEditIcon({ size = 20 }: { size?: IconSize }) {
  return <PencilSimpleIcon size={size} />;
}

export function ImageIcon({ size = 20 }: { size?: IconSize }) {
  return <PhosphorImageIcon size={size} />;
}

export function FileIcon({ size = 20 }: { size?: IconSize }) {
  return <PhosphorFileIcon size={size} />;
}

export function CommitIcon({ size = 20 }: { size?: IconSize }) {
  return <GitCommitIcon size={size} />;
}

export function ChevronIcon({ size = 16 }: { size?: IconSize }) {
  return <CaretRightIcon size={size} />;
}

export function GlobeIcon({ size = 20 }: { size?: IconSize }) {
  return <PhosphorGlobeIcon size={size} />;
}

export function ChatBubbleIcon({ size = 20 }: { size?: IconSize }) {
  return <ChatIcon size={size} />;
}

export function CopyIcon({ size = 16 }: { size?: IconSize }) {
  return <PhosphorCopyIcon size={size} />;
}
