/**
 * Custom in-app icon geometry, collected from the SVGs the app already draws.
 * Every icon uses the 24 grid. A new icon is added here, never inlined.
 */
export type IconStyle = "fill" | "bold";
export type IconPaint = "current" | "knockout" | "none";

export type IconShape =
  | {
      kind: "path";
      d: string;
      fill?: IconPaint;
      stroke?: IconPaint;
      strokeWidth?: number;
      strokeLinecap?: "round" | "butt" | "square";
      strokeLinejoin?: "round" | "miter" | "bevel";
      opacity?: number;
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      fill?: IconPaint;
      stroke?: IconPaint;
      strokeWidth?: number;
      strokeLinecap?: "round" | "butt" | "square";
      strokeLinejoin?: "round" | "miter" | "bevel";
      opacity?: number;
    }
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill?: IconPaint;
      stroke?: IconPaint;
      strokeWidth?: number;
      strokeLinecap?: "round" | "butt" | "square";
      strokeLinejoin?: "round" | "miter" | "bevel";
      opacity?: number;
    };

export type IconDefinition = {
  style: IconStyle;
  shapes: IconShape[];
};

const stroke = {
  fill: "none" as const,
  stroke: "current" as const,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export const iconRegistry = {
  "arrow-down": {
    style: "bold",
    shapes: [
      { kind: "path", d: "M12 5v14", ...stroke, strokeWidth: 2.2 },
      { kind: "path", d: "m6 13 6 6 6-6", ...stroke, strokeWidth: 2.2 },
    ],
  },
  "arrow-up": {
    style: "bold",
    shapes: [
      { kind: "path", d: "M12 19V5", ...stroke, strokeWidth: 2.2 },
      { kind: "path", d: "m6 11 6-6 6 6", ...stroke, strokeWidth: 2.2 },
    ],
  },
  attention: {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 12, fill: "current" },
      { kind: "path", d: "M12 6.5v6.5", fill: "none", stroke: "knockout", strokeWidth: 2.6, strokeLinecap: "round" },
      { kind: "circle", cx: 12, cy: 17, r: 1.4, fill: "knockout" },
    ],
  },
  bell: {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M12 3a6 6 0 0 0-6 6v2.2c0 .7-.2 1.4-.6 2L4 15.5c-.5.7 0 1.5.8 1.5h14.4c.8 0 1.3-.8.8-1.5l-1.4-2.3c-.4-.6-.6-1.3-.6-2V9a6 6 0 0 0-6-6Zm0 18a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 21Z",
        fill: "current",
      },
    ],
  },
  "caret-down": {
    style: "bold",
    shapes: [{ kind: "path", d: "m6 9 6 6 6-6", ...stroke, strokeWidth: 2.2 }],
  },
  check: {
    style: "bold",
    shapes: [
      { kind: "path", d: "M5.5 12.5 10 17 18.5 7.5", ...stroke, strokeWidth: 2.2 },
    ],
  },
  "caret-left": {
    style: "bold",
    shapes: [{ kind: "path", d: "m15 18-6-6 6-6", ...stroke, strokeWidth: 1.8 }],
  },
  "caret-right": {
    style: "bold",
    shapes: [{ kind: "path", d: "m9 5 7 7-7 7", ...stroke, strokeWidth: 2.2 }],
  },
  "chat-filled": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H12l-4 3.5V15H7.5A2.5 2.5 0 0 1 5 12.5z",
        ...stroke,
        strokeWidth: 1.8,
      },
    ],
  },
  "check-circle": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 12, fill: "current" },
      { kind: "path", d: "M6.8 12.1l3.5 3.5 7.1-7.3", fill: "none", stroke: "knockout", strokeWidth: 2.8, strokeLinecap: "round", strokeLinejoin: "round" },
    ],
  },
  chevron: {
    style: "bold",
    shapes: [{ kind: "path", d: "m9 5 7 7-7 7", ...stroke, strokeWidth: 2.2 }],
  },
  circle: {
    style: "fill",
    shapes: [{ kind: "circle", cx: 12, cy: 12, r: 9.5, fill: "none", stroke: "current", strokeWidth: 2 }],
  },
  "circle-notch": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 10, fill: "none", stroke: "current", strokeWidth: 3, opacity: 0.22 },
      { kind: "path", d: "M12 2a10 10 0 0 1 9.7 12.4", fill: "none", stroke: "current", strokeWidth: 3.5, strokeLinecap: "round" },
    ],
  },
  copy: {
    style: "fill",
    shapes: [
      { kind: "rect", x: 8, y: 8, width: 11, height: 11, rx: 2, fill: "none", stroke: "current", strokeWidth: 1.8 },
      { kind: "path", d: "M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1", fill: "none", stroke: "current", strokeWidth: 1.8 },
    ],
  },
  "dots-three": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 4.8, cy: 12, r: 2.16, fill: "current" },
      { kind: "circle", cx: 12, cy: 12, r: 2.16, fill: "current" },
      { kind: "circle", cx: 19.2, cy: 12, r: 2.16, fill: "current" },
    ],
  },
  exclaim: {
    style: "bold",
    shapes: [
      { kind: "path", d: "M12 6.5v7", ...stroke, strokeWidth: 2.2 },
      { kind: "circle", cx: 12, cy: 17.2, r: 1.3, fill: "current" },
    ],
  },
  eye: {
    style: "fill",
    shapes: [
      { kind: "path", d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z", ...stroke, strokeWidth: 2 },
      { kind: "circle", cx: 12, cy: 12, r: 3, ...stroke, strokeWidth: 2 },
    ],
  },
  "eye-off": {
    style: "fill",
    shapes: [
      { kind: "path", d: "M3 3l18 18", ...stroke, strokeWidth: 2 },
      { kind: "path", d: "M10.6 10.6a3 3 0 0 0 4.2 4.2", ...stroke, strokeWidth: 2 },
      { kind: "path", d: "M9.9 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a18.4 18.4 0 0 1-3.2 4.4", ...stroke, strokeWidth: 2 },
      { kind: "path", d: "M6.1 6.1C3.8 7.8 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.2-.8", ...stroke, strokeWidth: 2 },
    ],
  },
  "file-edit": {
    style: "fill",
    shapes: [
      { kind: "path", d: "M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z", fill: "current" },
      { kind: "path", d: "M14 3.8V8h4.4", fill: "none", stroke: "knockout", strokeWidth: 1.4 },
    ],
  },
  "file-text": {
    style: "fill",
    shapes: [
      { kind: "path", d: "M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z", fill: "current" },
    ],
  },
  "gear-six": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 3, ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z", ...stroke, strokeWidth: 1.8 },
    ],
  },
  "git-commit": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 4.2, fill: "current" },
      { kind: "path", d: "M3 12h5.2M15.8 12H21", fill: "none", stroke: "current", strokeWidth: 2.2, strokeLinecap: "round" },
    ],
  },
  globe: {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 10, fill: "current" },
      { kind: "path", d: "M2 9h20M2 15h20M12 2c-5.5 6-5.5 16 0 20M12 2c5.5 6 5.5 16 0 20", fill: "none", stroke: "knockout", strokeWidth: 1.6 },
    ],
  },
  human: {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 12, fill: "current" },
      { kind: "circle", cx: 12, cy: 8.5, r: 3, fill: "knockout" },
      { kind: "path", d: "M6.5 18.2c.5-5 10.5-5 11 0z", fill: "knockout" },
    ],
  },
  image: {
    style: "fill",
    shapes: [
      { kind: "rect", x: 3, y: 5, width: 18, height: 14, rx: 2.5, fill: "current" },
      { kind: "circle", cx: 9, cy: 10, r: 1.6, fill: "knockout" },
      { kind: "path", d: "M5.5 16.5 10 12l3 3 2.2-2.2 3.3 3.7H5.5Z", fill: "knockout" },
    ],
  },
  "list-filter": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M4 6h16M7 12h10M10 18h4",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "list-checks": {
    style: "fill",
    shapes: [
      { kind: "path", d: "M9 7h11M9 12h11M9 17h11", ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "M4.5 7.2 5.6 8.3 7.6 6", ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "M4.5 12.2 5.6 13.3 7.6 11", ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "M4.5 17.2 5.6 18.3 7.6 16", ...stroke, strokeWidth: 1.8 },
    ],
  },
  "pending-fallback": {
    style: "fill",
    shapes: [{ kind: "circle", cx: 12, cy: 12, r: 10.6, fill: "none", stroke: "current", strokeWidth: 2.8 }],
  },
  phone: {
    style: "fill",
    shapes: [
      { kind: "rect", x: 7, y: 3, width: 10, height: 18, rx: 2, fill: "none", stroke: "current", strokeWidth: 1.8 },
      { kind: "path", d: "M11 18h2", fill: "none", stroke: "current", strokeWidth: 1.8 },
    ],
  },
  plus: {
    style: "bold",
    shapes: [
      { kind: "rect", x: 4, y: 4, width: 16, height: 16, rx: 4, fill: "none", stroke: "current", strokeWidth: 1.8 },
      { kind: "path", d: "M12 8v8M8 12h8", fill: "none", stroke: "current", strokeWidth: 1.8 },
    ],
  },
  "plus-mark": {
    style: "bold",
    shapes: [{ kind: "path", d: "M12 6v12M6 12h12", ...stroke, strokeWidth: 2.2 }],
  },
  share: {
    style: "bold",
    shapes: [
      { kind: "path", d: "M12 4v10", ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "m8 8 4-4 4 4", ...stroke, strokeWidth: 1.8 },
      { kind: "path", d: "M6 12v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6", ...stroke, strokeWidth: 1.8 },
    ],
  },
  "terminal-window": {
    style: "fill",
    shapes: [
      { kind: "rect", x: 2, y: 4, width: 20, height: 16, rx: 3, fill: "current" },
      { kind: "path", d: "M7 9.2 10.2 12 7 14.8", fill: "none", stroke: "knockout", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "path", d: "M12.2 15.2h5", fill: "none", stroke: "knockout", strokeWidth: 1.8, strokeLinecap: "round" },
    ],
  },
  "warning-circle": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 12, fill: "current" },
      { kind: "rect", x: 7.7, y: 7, width: 3.1, height: 10, rx: 1.4, fill: "knockout" },
      { kind: "rect", x: 13.2, y: 7, width: 3.1, height: 10, rx: 1.4, fill: "knockout" },
    ],
  },
  x: {
    style: "bold",
    shapes: [{ kind: "path", d: "M7.2 7.2l9.6 9.6m0-9.6l-9.6 9.6", fill: "none", stroke: "current", strokeWidth: 2.6, strokeLinecap: "round" }],
  },
  "x-circle": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 12, fill: "current" },
      { kind: "path", d: "M8.4 8.4l7.2 7.2m0-7.2l-7.2 7.2", fill: "none", stroke: "knockout", strokeWidth: 2.8, strokeLinecap: "round" },
    ],
  },
} as const satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof iconRegistry;

export const iconNames = Object.keys(iconRegistry) as IconName[];
