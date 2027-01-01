import type { ElementType, HTMLAttributes, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Button as UiButton, type ButtonProps as UiButtonProps } from "@ui-sdk/react/button";
import { cn } from "@/ui/cn";

export type SpaceToken = 0 | 1 | 2 | 3 | 4 | 6 | 8;
export type TextVariant = "title" | "section" | "body" | "meta";
export type ButtonVariant = "primary" | "secondary";

const gapVariants = cva("", {
  variants: {
    gap: {
      0: "gap-ui-0",
      1: "gap-ui-1",
      2: "gap-ui-2",
      3: "gap-ui-3",
      4: "gap-ui-4",
      6: "gap-ui-6",
      8: "gap-ui-8",
    },
  },
  defaultVariants: {
    gap: 3,
  },
});

const textVariants = cva("", {
  variants: {
    variant: {
      title: "text-ui-title text-foreground",
      section: "text-ui-section text-foreground",
      body: "text-ui-body text-foreground",
      meta: "text-ui-meta text-muted-foreground",
    },
    muted: {
      true: "text-muted-foreground",
      false: "",
    },
  },
  defaultVariants: {
    variant: "body",
    muted: false,
  },
});

const rowVariants = cva("flex min-h-tap min-w-0", {
  variants: {
    align: {
      start: "items-start",
      center: "items-center",
      end: "items-end",
      stretch: "items-stretch",
    },
  },
  defaultVariants: {
    align: "center",
  },
});

const buttonVariants = cva(
  "inline-flex min-h-tap w-full cursor-pointer items-center justify-center rounded-ui-lg px-ui-4 text-ui-body font-ui-strong disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-foreground",
        secondary: "bg-transparent text-foreground",
      },
      size: {
        tap: "min-h-tap",
        control: "min-h-control",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "tap",
    },
  },
);

export function Page({
  children,
  testId,
  className,
  header,
  contentClassName,
  ...rest
}: {
  children: ReactNode;
  testId?: string;
  className?: string;
  header?: ReactNode;
  contentClassName?: string;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-testid={testId}
      className={cn("flex min-h-0 flex-1 flex-col bg-background text-foreground", className)}
      {...rest}
    >
      {header}
      <div
        className={cn(
          "column flex min-h-0 flex-1 flex-col overflow-y-auto pb-ui-8 pt-ui-2",
          contentClassName,
        )}
      >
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
      className={cn("flex flex-col gap-ui-2 pt-ui-8 first:pt-0", className)}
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
    <div data-testid={testId} className={cn("flex flex-col", gapVariants({ gap }), className)}>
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
  return (
    <div
      data-testid={testId}
      className={cn(rowVariants({ align }), gapVariants({ gap }), className)}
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
}: {
  variant?: TextVariant;
  as?: ElementType;
  children: ReactNode;
  className?: string;
  muted?: boolean;
  testId?: string;
}) {
  const Tag = as ?? (variant === "title" ? "h1" : variant === "section" ? "h2" : "p");
  return (
    <Tag
      data-testid={testId}
      className={cn(
        textVariants({
          variant,
          muted: Boolean(muted && variant !== "meta"),
        }),
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function Button({
  variant = "primary",
  size = "tap",
  children,
  className,
  type = "button",
  ...rest
}: {
  variant?: ButtonVariant;
  size?: VariantProps<typeof buttonVariants>["size"];
  className?: string;
} & UiButtonProps) {
  return (
    <UiButton
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...rest}
    >
      {children}
    </UiButton>
  );
}
