/**
 * Vendored icon geometry copied from design/final/icons.
 * Only icons the app uses are registered. A new icon is added here, never inlined.
 * caret-down is the Settings disclosure caret; design/final/icons has no caret-down file,
 * so its path matches the caret-right stroke rotated down.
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

export const iconRegistry = {
  "arrow-square-out": {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "arrow-up": {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "M12 19V5",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "m6 11 6-6 6 6",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  attention: {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 12,
        fill: "current",
      },
      {
        kind: "path",
        d: "M12 6.5v6.5",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 2.6,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "circle",
        cx: 12,
        cy: 17,
        r: 1.4,
        fill: "knockout",
      },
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
    shapes: [
      {
        kind: "path",
        d: "m5 9 7 7 7-7",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "caret-left": {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "m15 18-6-6 6-6",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "caret-right": {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "m9 5 7 7-7 7",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "chat-filled": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M5 3.5h14A3.5 3.5 0 0 1 22.5 7v9A3.5 3.5 0 0 1 19 19.5h-6.2L7 23v-3.5H5A3.5 3.5 0 0 1 1.5 16V7A3.5 3.5 0 0 1 5 3.5Z",
        fill: "current",
      },
    ],
  },
  "check-circle": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 12,
        fill: "current",
      },
      {
        kind: "path",
        d: "M6.8 12.1l3.5 3.5 7.1-7.3",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 2.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  chevron: {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "m9 5 7 7-7 7",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  circle: {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 9.5,
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "circle-notch": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 10,
        fill: "none",
        stroke: "current",
        strokeWidth: 3,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        opacity: 0.22,
      },
      {
        kind: "path",
        d: "M12 2a10 10 0 0 1 9.7 12.4",
        fill: "none",
        stroke: "current",
        strokeWidth: 3.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  copy: {
    style: "fill",
    shapes: [
      {
        kind: "rect",
        x: 8,
        y: 8,
        width: 11,
        height: 11,
        rx: 2,
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "dots-three": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 5,
        cy: 12,
        r: 1.8,
        fill: "current",
      },
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 1.8,
        fill: "current",
      },
      {
        kind: "circle",
        cx: 19,
        cy: 12,
        r: 1.8,
        fill: "current",
      },
    ],
  },
  eye: {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z",
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 3,
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "eye-off": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M3 3l18 18",
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M10.6 10.6a3 3 0 0 0 4.2 4.2",
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M9.9 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a18.4 18.4 0 0 1-3.2 4.4",
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M6.1 6.1C3.8 7.8 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.2-.8",
        fill: "none",
        stroke: "current",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "file-edit": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z",
        fill: "current",
      },
      {
        kind: "path",
        d: "M14 3.8V8h4.4",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "file-text": {
    style: "fill",
    shapes: [
      {
        kind: "path",
        d: "M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z",
        fill: "current",
      },
    ],
  },
  "gear-six": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 3,
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "git-commit": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 4.2,
        fill: "current",
      },
      {
        kind: "path",
        d: "M3 12h5.2M15.8 12H21",
        fill: "none",
        stroke: "current",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  globe: {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 10,
        fill: "current",
      },
      {
        kind: "path",
        d: "M2 9h20M2 15h20M12 2c-5.5 6-5.5 16 0 20M12 2c5.5 6 5.5 16 0 20",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 1.6,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  human: {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 12,
        fill: "current",
      },
      {
        kind: "circle",
        cx: 12,
        cy: 8.5,
        r: 3,
        fill: "knockout",
      },
      {
        kind: "path",
        d: "M6.5 18.2c.5-5 10.5-5 11 0z",
        fill: "knockout",
      },
    ],
  },
  image: {
    style: "fill",
    shapes: [
      {
        kind: "rect",
        x: 3,
        y: 5,
        width: 18,
        height: 14,
        rx: 2.5,
        fill: "current",
      },
      {
        kind: "circle",
        cx: 9,
        cy: 10,
        r: 1.6,
        fill: "knockout",
      },
      {
        kind: "path",
        d: "M5.5 16.5 10 12l3 3 2.2-2.2 3.3 3.7H5.5Z",
        fill: "knockout",
      },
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
  filter: {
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
      {
        kind: "path",
        d: "M9 7h11M9 12h11M9 17h11",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M4.5 7.2 5.6 8.3 7.6 6",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M4.5 12.2 5.6 13.3 7.6 11",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M4.5 17.2 5.6 18.3 7.6 16",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "pending-fallback": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 10.6,
        fill: "none",
        stroke: "current",
        strokeWidth: 2.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  phone: {
    style: "fill",
    shapes: [
      {
        kind: "rect",
        x: 7,
        y: 3,
        width: 10,
        height: 18,
        rx: 2,
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M11 18h2",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  plus: {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "M12 5v14M5 12h14",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "terminal-window": {
    style: "fill",
    shapes: [
      {
        kind: "rect",
        x: 2,
        y: 4,
        width: 20,
        height: 16,
        rx: 3,
        fill: "current",
      },
      {
        kind: "path",
        d: "M7 9.2 10.2 12 7 14.8",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M12.2 15.2h5",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "warning-circle": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 9,
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      {
        kind: "path",
        d: "M12 7v6m0 3.5v.5",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  x: {
    style: "bold",
    shapes: [
      {
        kind: "path",
        d: "m6 6 12 12M18 6 6 18",
        fill: "none",
        stroke: "current",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  "stage-upcoming": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 12,
        fill: "current",
      },
    ],
  },
  "x-circle": {
    style: "fill",
    shapes: [
      {
        kind: "circle",
        cx: 12,
        cy: 12,
        r: 12,
        fill: "current",
      },
      {
        kind: "path",
        d: "M8.4 8.4l7.2 7.2m0-7.2l-7.2 7.2",
        fill: "none",
        stroke: "knockout",
        strokeWidth: 2.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    ],
  },
  spinner: {
    style: "fill",
    shapes: [
      { kind: "path", d: "M12 7.5L12 2", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 1 },
      { kind: "path", d: "M15.18 8.82L19.07 4.93", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.895 },
      { kind: "path", d: "M16.5 12L22 12", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.79 },
      { kind: "path", d: "M15.18 15.18L19.07 19.07", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.685 },
      { kind: "path", d: "M12 16.5L12 22", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.58 },
      { kind: "path", d: "M8.82 15.18L4.93 19.07", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.475 },
      { kind: "path", d: "M7.5 12L2 12", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.37 },
      { kind: "path", d: "M8.82 8.82L4.93 4.93", fill: "none", stroke: "current", strokeWidth: 2.1, strokeLinecap: "round", opacity: 0.265 },
    ],
  },
  "git-pull-request": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 4.5, cy: 4.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 4.5, cy: 19.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 19.5, cy: 19.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "path", d: "M4.5 7.5v9M19.5 16.5V9a4.5 4.5 0 0 0-4.5-4.5h-4m3-3-3 3 3 3", fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
    ],
  },
  "git-merge": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 4.5, cy: 4.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 4.5, cy: 19.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 19.5, cy: 12, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "path", d: "M4.5 7.5v9m0-9c0 4.5 5 4.5 12 4.5", fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
    ],
  },
  "git-pull-request-closed": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 4.5, cy: 4.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 4.5, cy: 19.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "circle", cx: 19.5, cy: 19.5, r: 3, fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "path", d: "M4.5 7.5v9M19.5 16.5V12M16.5 2l6 6m0-6-6 6", fill: "none", stroke: "current", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" },
    ],
  },
  "check-circle-muted": {
    style: "fill",
    shapes: [
      { kind: "circle", cx: 12, cy: 12, r: 10, fill: "none", stroke: "current", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
      { kind: "path", d: "m7.5 12.2 3 3 6-6.2", fill: "none", stroke: "current", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
    ],
  },
} as const satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof iconRegistry;

export const iconNames = Object.keys(iconRegistry) as IconName[];
