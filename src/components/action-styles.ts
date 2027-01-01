import { cva } from "class-variance-authority";

export const actionVariants = cva(
  "min-h-tap min-w-tap rounded-ui-lg px-4 text-ui-body font-ui-strong",
  {
    variants: {
      variant: {
        primary:
          "border-0 bg-primary text-primary-foreground hover:opacity-90",
        secondary: "border border-border bg-background text-foreground",
      },
    },
    defaultVariants: {
      variant: "primary",
    },
  },
);

export const PRIMARY_ACTION_CLASS = actionVariants({ variant: "primary" });

export const SECONDARY_ACTION_CLASS = actionVariants({ variant: "secondary" });

export const DECISION_CARD_CLASS =
  "flex w-full max-w-full min-w-0 flex-col gap-2 rounded-ui-lg border border-border bg-background px-4 py-3 shadow-sm";
