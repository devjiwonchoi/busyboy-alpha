import type { SVGProps } from "react";
import { Icon as RegistryIcon, type IconName, type IconSize } from "@/components/icons";

export type { IconSize };

export type IconProps = {
  size?: IconSize;
  className?: string;
  title?: string;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">;

function registryIcon(name: IconName) {
  return function NamedIcon({ size = 20, className, title }: IconProps) {
    return <RegistryIcon name={name} size={size} className={className} label={title} />;
  };
}

export function Icon({
  size = 20,
  className,
  title,
}: IconProps) {
  return <RegistryIcon name="circle" size={size} className={className} label={title} />;
}

export const ChatIcon = registryIcon("chat-filled");
export const ListChecksIcon = registryIcon("list-checks");
export const GearIcon = registryIcon("gear-six");
export const CheckCircleIcon = registryIcon("check-circle");
export const XCircleIcon = registryIcon("x-circle");
export const UserCircleIcon = registryIcon("human");
export const CircleIcon = registryIcon("circle");
export const CircleNotchIcon = registryIcon("circle-notch");
export const ClockIcon = registryIcon("circle");
export const PauseCircleIcon = registryIcon("circle");
export const PlayCircleIcon = registryIcon("circle-notch");
export const WarningCircleIcon = registryIcon("attention");
export const TerminalIcon = registryIcon("terminal-window");
export const FileIcon = registryIcon("file-text");
export const FileTextIcon = registryIcon("file-text");
export const PencilSimpleIcon = registryIcon("file-edit");
export const ImageIcon = registryIcon("image");
export const GitCommitIcon = registryIcon("git-commit");
export const GlobeIcon = registryIcon("globe");
export const CopyIcon = registryIcon("copy");
export const BellIcon = registryIcon("bell");
export const DeviceMobileIcon = registryIcon("phone");
export const EyeIcon = registryIcon("eye");
export const EyeSlashIcon = registryIcon("eye-off");
export const PaperclipIcon = registryIcon("plus");
export const CaretRightIcon = registryIcon("caret-right");
export const CaretLeftIcon = registryIcon("caret-left");
export const CaretDownIcon = registryIcon("caret-down");
export const ArrowLeftIcon = registryIcon("caret-left");
export const ArrowUpIcon = registryIcon("arrow-up");
export const ArrowsOutIcon = registryIcon("arrow-square-out");
export const PlusIcon = registryIcon("plus");
export const ExportIcon = registryIcon("arrow-square-out");
export const ShareIcon = registryIcon("arrow-square-out");
export const CheckIcon = registryIcon("check-circle");
export const XIcon = registryIcon("x");
export const FilterIcon = registryIcon("filter");
export const DotsThreeIcon = registryIcon("dots-three");
export const AttentionIcon = registryIcon("attention");
