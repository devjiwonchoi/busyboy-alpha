import type { IconName, IconPaint, IconShape } from "./registry";
import { iconRegistry } from "./registry";

export type IconSize = 16 | 20 | 24;

export type IconProps = {
  name: IconName;
  size?: IconSize;
  className?: string;
  /** Accessible name. Omit for decorative icons, which stay aria-hidden. */
  label?: string;
};

function paint(value: IconPaint | undefined, fallback: IconPaint): string {
  const resolved = value ?? fallback;
  if (resolved === "knockout") return "var(--ui-background)";
  if (resolved === "none") return "none";
  return "currentColor";
}

function Shape({ shape }: { shape: IconShape }) {
  const fill = paint(shape.fill, shape.stroke ? "none" : "current");
  const stroke = shape.stroke ? paint(shape.stroke, "current") : undefined;
  const common = {
    fill,
    stroke,
    strokeWidth: shape.strokeWidth,
    strokeLinecap: shape.strokeLinecap,
    strokeLinejoin: shape.strokeLinejoin,
    opacity: shape.opacity,
  };
  if (shape.kind === "path") return <path d={shape.d} {...common} />;
  if (shape.kind === "circle") {
    return <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...common} />;
  }
  return (
    <rect
      x={shape.x}
      y={shape.y}
      width={shape.width}
      height={shape.height}
      rx={shape.rx}
      {...common}
    />
  );
}

export function Icon({ name, size = 20, className, label }: IconProps) {
  const icon = iconRegistry[name];
  const sizeClass = size === 16 ? "icon-sm" : size === 24 ? "icon-lg" : "";
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={["icon", sizeClass, className].filter(Boolean).join(" ")}
      data-icon={name}
      data-style={icon.style}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      {label ? <title>{label}</title> : null}
      {icon.shapes.map((shape, index) => (
        <Shape key={index} shape={shape} />
      ))}
    </svg>
  );
}
