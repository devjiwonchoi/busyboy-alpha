import { extendTailwindMerge } from "tailwind-merge";

const spacing = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "6",
  "8",
  "ui-0",
  "ui-1",
  "ui-2",
  "ui-3",
  "ui-4",
  "ui-6",
  "ui-8",
  "tap",
  "control",
  "header",
  "icon-sm",
  "icon-md",
  "icon-lg",
];

const merge = extendTailwindMerge({
  extend: {
    theme: {
      spacing,
      text: ["ui-title", "ui-section", "ui-body", "ui-meta"],
      radius: ["ui", "ui-lg"],
      font: ["sans", "mono"],
      "font-weight": ["normal", "ui-strong"],
      leading: ["none", "ui-title", "ui-section", "ui-body", "ui-meta"],
      container: ["ui-page", "ui-column", "ui-wide", "ui-bubble", "ui-bubble-user"],
    },
  },
});

export function cn(...parts: Array<string | false | null | undefined>) {
  return merge(parts.filter(Boolean).join(" "));
}
