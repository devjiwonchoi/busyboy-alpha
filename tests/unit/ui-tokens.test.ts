import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tokens = readFileSync(path.resolve("src/ui/tokens.css"), "utf8");
const globals = readFileSync(path.resolve("src/app/globals.css"), "utf8");
const layout = readFileSync(path.resolve("src/ui/layout.tsx"), "utf8");
const shell = readFileSync(path.resolve("src/ui/shell.tsx"), "utf8");
const scrollArea = readFileSync(path.resolve("src/ui/scroll-area.tsx"), "utf8");
const primitives = readFileSync(path.resolve("src/ui/primitives.css"), "utf8");
const icons = readFileSync(path.resolve("src/ui/icons.tsx"), "utf8");

describe("design tokens", () => {
  it("defines spacing, type, and radius CSS variables", () => {
    for (const token of [
      "--ui-space-1: 4px",
      "--ui-space-2: 8px",
      "--ui-space-3: 12px",
      "--ui-space-4: 16px",
      "--ui-space-6: 24px",
      "--ui-space-8: 32px",
      "--ui-title-size: 28px",
      "--ui-section-size: 20px",
      "--ui-body-size: 16px",
      "--ui-meta-size: 13px",
      "--ui-weight-regular: 400",
      "--ui-weight-strong: 600",
      "--ui-radius-sm: 4px",
      "--ui-radius-lg: 16px",
      "--ui-tap: 44px",
      "--ui-header-h: 56px",
      "--ui-bp-tablet: 768px",
      "--ui-bp-desktop: 1024px",
      "--ui-column: 720px",
    ]) {
      expect(tokens).toContain(token);
    }
    expect(tokens).not.toContain("--ui-rail-w");
    expect(tokens).not.toContain("--ui-column-wide");
    expect(primitives).not.toContain("ui-rail-w");
    expect(primitives).not.toContain("ui-column-wide");
    expect(primitives).not.toContain("column-wide");
    expect(primitives).toContain(".section-title");
    expect(primitives).not.toMatch(/\.app-nav \{[^}]*flex-direction:\s*column/);
  });

  it("maps tokens into the Tailwind theme", () => {
    expect(globals).toContain("--spacing: initial");
    expect(globals).toContain("--spacing-*: initial");
    expect(globals).toContain("--text-*: initial");
    expect(globals).toContain("--font-weight-*: initial");
    expect(globals).toContain("--radius-*: initial");
    expect(globals).toContain("--color-*: initial");
    expect(globals).toContain("--spacing-ui-4: var(--ui-space-4)");
    expect(globals).toContain("--spacing-tap: var(--ui-tap)");
    expect(globals).toContain("--text-ui-title: var(--ui-title-size)");
    expect(globals).toContain("--radius-ui-lg: var(--ui-radius-lg)");
    expect(tokens).not.toContain("--ui-space-5");
    expect(tokens).not.toContain("--ui-radius-md");
    expect(tokens).not.toContain("--ui-radius-full");
    expect(globals).toContain('@import "../ui/tokens.css"');
    expect(globals.indexOf('@import "../ui/tokens.css"')).toBeGreaterThan(
      globals.indexOf('@import "@ui-sdk/core/web.css"'),
    );
  });
});

describe("layout primitives", () => {
  it("exports Page, Section, Row, Stack, and Text", () => {
    expect(shell).toContain("export function Page");
    expect(shell).toContain("ScrollArea");
    expect(shell).not.toContain("page-body");
    expect(scrollArea).toContain("scroll-area-viewport");
    expect(layout).not.toContain("export function Page");
    expect(layout).not.toContain("overflow-y-auto");
    expect(layout).toContain("export function Section");
    expect(layout).toContain("export function SectionHeader");
    expect(layout).toContain("section-title");
    expect(layout).toContain("export function Row");
    expect(layout).toContain("export function Stack");
    expect(layout).toContain("export function Text");
    expect(layout).toContain("export function Button");
  });

  it("separates sections with whitespace and no lines or card bubbles", () => {
    const section = layout.slice(layout.indexOf("export function Section"));
    const nextExport = section.indexOf("export function Stack");
    const body = section.slice(0, nextExport);
    expect(body).toContain("pt-ui-8");
    expect(body).not.toMatch(/border|shadow|rounded|bg-\[var\(--ui-muted\)\]/);
  });

  it("lets button text colors override the inherited foreground", () => {
    expect(primitives).toContain("button, input, textarea, select { font: inherit; }");
    expect(primitives).not.toMatch(/button[^{]*\{[^}]*color:\s*inherit/);
  });

  it("uses token gap and type classes instead of arbitrary values", () => {
    expect(layout).toContain("px-ui-4");
    expect(layout).toContain("min-h-tap");
    expect(layout).toContain("gap-ui-3");
    expect(layout).toContain("text-ui-title");
    expect(layout).toContain("text-ui-section");
    expect(layout).toContain("text-ui-body");
    expect(layout).toContain("text-ui-meta");
    expect(layout).not.toMatch(/(?:^|[\s"'`])(?:p|m|gap|px|py|pt|pb|pl|pr|mx|my|mt|mb)-\[/);
    expect(layout).not.toMatch(/text-\[[0-9]/);
    expect(layout).toContain("class-variance-authority");
    expect(layout).toContain("cva(");
    expect(layout).toContain("from \"@/ui/cn\"");
  });
});

describe("registry icons", () => {
  it("renders app icons from the shared registry", () => {
    expect(icons).not.toMatch(/@phosphor-icons|phosphor-react/);
    expect(icons).not.toContain("data-weight");
    expect(icons).toContain('from "@/components/icons"');
    expect(icons).toContain("export type { IconSize }");
    expect(icons).toContain("export function Icon");
    expect(icons).toContain('registryIcon("chat-filled")');
    expect(icons).toContain('registryIcon("gear-six")');
    expect(icons).toContain('registryIcon("check-circle")');
    expect(icons).toContain('registryIcon("caret-right")');
    expect(icons).toContain('registryIcon("caret-left")');
    expect(icons).toContain('registryIcon("filter")');
  });
});

describe("prototype Inter", () => {
  it("loads the same Inter variable file the prototype uses", () => {
    const rootLayout = readFileSync(path.resolve("src/app/layout.tsx"), "utf8");
    expect(rootLayout).toContain('from "next/font/local"');
    expect(rootLayout).toContain("./fonts/Inter-Variable.ttf");
    expect(rootLayout).not.toContain("next/font/google");
  });
});
