import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tokens = readFileSync(path.resolve("src/ui/tokens.css"), "utf8");
const globals = readFileSync(path.resolve("src/app/globals.css"), "utf8");
const layout = readFileSync(path.resolve("src/ui/layout.tsx"), "utf8");
const icons = readFileSync(path.resolve("src/ui/icons.tsx"), "utf8");

describe("design tokens", () => {
  it("defines spacing, type, and radius CSS variables", () => {
    for (const token of [
      "--ui-space-1",
      "--ui-space-5",
      "--ui-space-8",
      "--ui-text-title",
      "--ui-text-section",
      "--ui-text-body",
      "--ui-text-meta",
      "--ui-leading-title",
      "--ui-weight-title",
      "--ui-radius-sm",
      "--ui-radius-lg",
      "--ui-radius-full",
    ]) {
      expect(tokens).toContain(token);
    }
  });

  it("maps tokens into the Tailwind theme", () => {
    expect(tokens).toContain("@theme inline");
    expect(tokens).toContain("--spacing-ui-5: var(--ui-space-5)");
    expect(tokens).toContain("--text-ui-title: var(--ui-text-title)");
    expect(tokens).toContain("--radius-ui-md: var(--ui-radius-md)");
    expect(globals).toContain('@import "../ui/tokens.css"');
  });
});

describe("layout primitives", () => {
  it("exports Page, Section, Row, Stack, and Text", () => {
    expect(layout).toContain("export function Page");
    expect(layout).toContain("export function Section");
    expect(layout).toContain("export function Row");
    expect(layout).toContain("export function Stack");
    expect(layout).toContain("export function Text");
  });

  it("separates sections with whitespace and no lines or card bubbles", () => {
    const section = layout.slice(layout.indexOf("export function Section"));
    const nextExport = section.indexOf("export function Stack");
    const body = section.slice(0, nextExport);
    expect(body).toContain("pt-ui-8");
    expect(body).not.toMatch(/border|shadow|rounded|bg-\[var\(--ui-muted\)\]/);
  });

  it("uses token gap and type classes instead of arbitrary values", () => {
    expect(layout).toContain("gap-ui-3");
    expect(layout).toContain("text-ui-title");
    expect(layout).toContain("text-ui-section");
    expect(layout).toContain("text-ui-body");
    expect(layout).toContain("text-ui-meta");
    expect(layout).not.toMatch(/(?:^|[\s"'`])(?:p|m|gap|px|py|pt|pb|pl|pr|mx|my|mt|mb)-\[/);
    expect(layout).not.toMatch(/text-\[[0-9]/);
  });
});

describe("Phosphor icons", () => {
  it("embeds only local Bold and Fill SVGs", () => {
    expect(icons).not.toMatch(/@phosphor-icons|phosphor-react/);
    expect(icons).toContain('data-weight="fill"');
    expect(icons).toContain('data-weight="bold"');
    expect(icons).toContain('viewBox="0 0 256 256"');
    expect(icons).toContain('fill="currentColor"');
  });

  it("uses Fill for status and nav icons and Bold for arrows and chevrons", () => {
    expect(icons).toMatch(/export function ChatIcon[\s\S]*data-weight="fill"/);
    expect(icons).toMatch(/export function GearIcon[\s\S]*data-weight="fill"/);
    expect(icons).toMatch(/export function CheckCircleIcon[\s\S]*data-weight="fill"/);
    expect(icons).toMatch(/export function CaretRightIcon[\s\S]*data-weight="bold"/);
    expect(icons).toMatch(/export function CaretLeftIcon[\s\S]*data-weight="bold"/);
    expect(icons).toMatch(/export function ArrowLeftIcon[\s\S]*data-weight="bold"/);
  });
});
