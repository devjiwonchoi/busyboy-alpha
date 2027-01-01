import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from "react";

export type SpaceToken = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12;
export type TextVariant = "title" | "section" | "body" | "meta";

const GAP_CLASS: Record<SpaceToken, string> = {
  0: "gap-ui-0",
  1: "gap-ui-1",
  2: "gap-ui-2",
  3: "gap-ui-3",
  4: "gap-ui-4",
  5: "gap-ui-5",
  6: "gap-ui-6",
  8: "gap-ui-8",
  10: "gap-ui-10",
  12: "gap-ui-12",
};

const TEXT_CLASS: Record<TextVariant, string> = {
  title: "text-ui-title font-bold tracking-tight text-foreground",
  section: "text-ui-section font-bold text-foreground",
  body: "text-ui-body text-foreground",
  meta: "text-ui-meta text-muted-foreground",
};

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function Page({
  children,
  testId,
  className,
  ...rest
}: {
  children: ReactNode;
  testId?: string;
  className?: string;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-testid={testId}
      className={cx(
        "flex min-h-0 flex-1 flex-col bg-background text-foreground",
        className,
      )}
      {...rest}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-ui-page flex-1 flex-col overflow-y-auto px-ui-5 pb-ui-8 pt-ui-2 md:px-ui-10 md:pt-ui-4">
        {children}
      </div>
    </div>
  );
}

export function Section({
  title,
  children,
  testId,
  className,
}: {
  title?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={cx("flex flex-col gap-ui-2 pt-ui-8 first:pt-0", className)}
    >
      {title ? <Text variant="section">{title}</Text> : null}
      <div className="flex flex-col gap-ui-2">{children}</div>
    </section>
  );
}

export function Stack({
  children,
  gap = 3,
  className,
  testId,
}: {
  children: ReactNode;
  gap?: SpaceToken;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cx("flex flex-col", GAP_CLASS[gap], className)}
    >
      {children}
    </div>
  );
}

export function Row({
  children,
  gap = 3,
  align = "center",
  className,
  testId,
}: {
  children: ReactNode;
  gap?: SpaceToken;
  align?: "start" | "center" | "end" | "stretch";
  className?: string;
  testId?: string;
}) {
  const alignClass =
    align === "start"
      ? "items-start"
      : align === "end"
        ? "items-end"
        : align === "stretch"
          ? "items-stretch"
          : "items-center";
  return (
    <div
      data-testid={testId}
      className={cx("flex min-w-0", alignClass, GAP_CLASS[gap], className)}
    >
      {children}
    </div>
  );
}

export function Text({
  variant = "body",
  as,
  children,
  className,
  muted,
  testId,
  style,
}: {
  variant?: TextVariant;
  as?: ElementType;
  children: ReactNode;
  className?: string;
  muted?: boolean;
  testId?: string;
  style?: CSSProperties;
}) {
  const Tag = as ?? (variant === "title" ? "h1" : variant === "section" ? "h2" : "p");
  return (
    <Tag
      data-testid={testId}
      className={cx(
        TEXT_CLASS[variant],
        muted && variant !== "meta" ? "text-muted-foreground" : null,
        className,
      )}
      style={style}
    >
      {children}
    </Tag>
  );
}
