import { Icon as RegistryIcon, type IconName, type IconSize } from "@/components/icons";

export type { IconSize };

export type IconProps = {
  size?: IconSize;
  className?: string;
  title?: string;
};

function AppIcon({
  name,
  title,
  ...props
}: IconProps & { name: IconName }) {
  return <RegistryIcon name={name} label={title} {...props} />;
}

export function Icon(props: IconProps & { name: IconName }) {
  return <AppIcon {...props} />;
}

export function ChatIcon(props: IconProps) {
  return <AppIcon name="chat-filled" {...props} />;
}

export function ListChecksIcon(props: IconProps) {
  return <AppIcon name="list-checks" {...props} />;
}

export function GearIcon(props: IconProps) {
  return <AppIcon name="gear-six" {...props} />;
}

export function CheckCircleIcon(props: IconProps) {
  return <AppIcon name="check-circle" {...props} />;
}

export function XCircleIcon(props: IconProps) {
  return <AppIcon name="x-circle" {...props} />;
}

export function UserCircleIcon(props: IconProps) {
  return <AppIcon name="human" {...props} />;
}

export function CircleIcon(props: IconProps) {
  return <AppIcon name="circle" {...props} />;
}

export function CircleNotchIcon(props: IconProps) {
  return <AppIcon name="circle-notch" {...props} />;
}

export function WarningCircleIcon(props: IconProps) {
  return <AppIcon name="warning-circle" {...props} />;
}

export function TerminalIcon(props: IconProps) {
  return <AppIcon name="terminal-window" {...props} />;
}

export function FileIcon(props: IconProps) {
  return <AppIcon name="file-text" {...props} />;
}

export function FileTextIcon(props: IconProps) {
  return <AppIcon name="file-text" {...props} />;
}

export function PencilSimpleIcon(props: IconProps) {
  return <AppIcon name="file-edit" {...props} />;
}

export function ImageIcon(props: IconProps) {
  return <AppIcon name="image" {...props} />;
}

export function GitCommitIcon(props: IconProps) {
  return <AppIcon name="git-commit" {...props} />;
}

export function GlobeIcon(props: IconProps) {
  return <AppIcon name="globe" {...props} />;
}

export function CopyIcon(props: IconProps) {
  return <AppIcon name="copy" {...props} />;
}

export function BellIcon(props: IconProps) {
  return <AppIcon name="bell" {...props} />;
}

export function DeviceMobileIcon(props: IconProps) {
  return <AppIcon name="phone" {...props} />;
}

export function EyeIcon(props: IconProps) {
  return <AppIcon name="eye" {...props} />;
}

export function EyeSlashIcon(props: IconProps) {
  return <AppIcon name="eye-off" {...props} />;
}

export function CaretRightIcon(props: IconProps) {
  return <AppIcon name="caret-right" {...props} />;
}

export function CaretLeftIcon(props: IconProps) {
  return <AppIcon name="caret-left" {...props} />;
}

export function CaretDownIcon(props: IconProps) {
  return <AppIcon name="caret-down" {...props} />;
}

export function ArrowLeftIcon(props: IconProps) {
  return <AppIcon name="caret-left" {...props} />;
}

export function ArrowUpIcon(props: IconProps) {
  return <AppIcon name="arrow-up" {...props} />;
}

export function ArrowsOutIcon(props: IconProps) {
  return <AppIcon name="arrow-square-out" {...props} />;
}

export function PlusIcon(props: IconProps) {
  return <AppIcon name="plus" {...props} />;
}

export function ExportIcon(props: IconProps) {
  return <AppIcon name="arrow-square-out" {...props} />;
}

export function ShareIcon(props: IconProps) {
  return <AppIcon name="arrow-up" {...props} />;
}

export function CheckIcon(props: IconProps) {
  return <AppIcon name="check-circle" {...props} />;
}

export function XIcon(props: IconProps) {
  return <AppIcon name="x" {...props} />;
}

export function ClockIcon(props: IconProps) {
  return <AppIcon name="circle" {...props} />;
}

export function PauseCircleIcon(props: IconProps) {
  return <AppIcon name="warning-circle" {...props} />;
}

export function PlayCircleIcon(props: IconProps) {
  return <AppIcon name="circle-notch" {...props} />;
}

export function PaperclipIcon(props: IconProps) {
  return <AppIcon name="file-text" {...props} />;
}
