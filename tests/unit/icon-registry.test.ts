import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Icon, iconNames, iconRegistry } from "@/components/icons";

const bold = new Set([
  "arrow-square-out",
  "arrow-up",
  "caret-down",
  "caret-left",
  "caret-right",
  "chevron",
  "plus",
  "x",
]);

describe("icon registry", () => {
  it("keeps the Phosphor license notice", () => {
    const license = readFileSync("src/components/icons/LICENSE", "utf8");
    expect(license).toContain("MIT License");
    expect(license).toContain("Phosphor Icons");
    expect(license).toContain("design/final/icons");
  });

  it("registers only the icons the app uses, each with a fixed style", () => {
    expect(iconNames.length).toBeGreaterThan(0);
    for (const name of iconNames) {
      const entry = iconRegistry[name];
      expect(entry.shapes.length).toBeGreaterThan(0);
      expect(entry.style).toBe(bold.has(name) ? "bold" : "fill");
    }
    expect(iconRegistry["chat-filled"].style).toBe("fill");
    expect(iconRegistry["gear-six"].style).toBe("fill");
    expect(iconRegistry["check-circle"].style).toBe("fill");
    expect(iconRegistry["caret-left"].style).toBe("bold");
    expect(iconRegistry.plus.style).toBe("bold");
    expect(iconRegistry.x.style).toBe("bold");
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
});
