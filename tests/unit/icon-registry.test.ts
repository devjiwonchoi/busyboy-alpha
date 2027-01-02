import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Icon, iconNames, iconRegistry } from "@/components/icons";

const bold = new Set([
  "arrow-down",
  "arrow-up",
  "caret-down",
  "caret-left",
  "caret-right",
  "check",
  "chevron",
  "exclaim",
  "plus",
  "plus-mark",
  "share",
  "x",
]);

function walk(dir: string, files: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === ".next") continue;
      walk(full, files);
      continue;
    }
    files.push(full);
  }
  return files;
}

describe("icon registry", () => {
  it("uses the original in-app chat, gear, and caret paths", () => {
    const chat = iconRegistry["chat-filled"].shapes[0];
    const gear = iconRegistry["gear-six"].shapes[1];
    const caret = iconRegistry["caret-left"].shapes[0];
    expect(chat.kind === "path" && chat.d).toContain("M5 6.5A2.5 2.5 0 0 1 7.5 4h9");
    expect(gear.kind === "path" && gear.d).toContain("M19.4 15a1.7 1.7 0 0 0 .3 1.8");
    expect(caret.kind === "path" && caret.d).toBe("m15 18-6-6 6-6");
  });

  it("registers only the icons the app uses, each with a fixed style", () => {
    expect(iconNames.length).toBeGreaterThan(0);
    for (const name of iconNames) {
      const entry = iconRegistry[name];
      expect(entry.shapes.length).toBeGreaterThan(0);
      expect(entry.style).toBe(bold.has(name) ? "bold" : "fill");
    }
  });

  it("draws every icon on the 24 grid", () => {
    const markup = renderToStaticMarkup(
      createElement(Icon, { name: "gear-six", size: 16 }),
    );
    expect(markup).toContain('viewBox="0 0 24 24"');
    for (const name of iconNames) {
      const icon = renderToStaticMarkup(createElement(Icon, { name, size: 24 }));
      expect(icon).toContain('viewBox="0 0 24 24"');
      expect(icon).toContain(`data-icon="${name}"`);
    }
  });

  it("renders currentColor, hides decorative icons, and labels meaningful ones", () => {
    const decorative = renderToStaticMarkup(
      createElement(Icon, { name: "gear-six", size: 24 }),
    );
    expect(decorative).toContain('width="24"');
    expect(decorative).toContain('aria-hidden="true"');
    expect(decorative).toContain("currentColor");
    expect(decorative).not.toContain("aria-label");

    const labeled = renderToStaticMarkup(
      createElement(Icon, { name: "x", size: 16, label: "Close" }),
    );
    expect(labeled).toContain('width="16"');
    expect(labeled).toContain('role="img"');
    expect(labeled).toContain('aria-label="Close"');
    expect(labeled).not.toContain("aria-hidden");
  });

  it("fails if a Phosphor import or dependency comes back", () => {
    const banned = /@phosphor-icons|phosphor-react|from ["']phosphor|Phosphor[A-Z]\w*Icon/;
    const roots = ["package.json", "pnpm-lock.yaml", "src", "tests"];
    const hits: string[] = [];
    for (const root of roots) {
      const files = statSync(root).isDirectory() ? walk(root) : [root];
      for (const file of files) {
        if (file.endsWith("icon-registry.test.ts")) continue;
        const text = readFileSync(file, "utf8");
        if (banned.test(text) || /phosphor/i.test(text)) hits.push(file);
      }
    }
    expect(hits).toEqual([]);
  });
});
