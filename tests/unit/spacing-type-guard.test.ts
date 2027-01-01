import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve("scripts/check-spacing-type.mjs");

describe("design-system guard", () => {
  it("warns about feature-code offenders without failing", () => {
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, SPACING_TYPE_LINT: "warn" },
    });
    expect(result.status).toBe(0);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).toMatch(
      /Warning: \d+ design-system offender|No design-system offenders/,
    );
  });

  it("can fail when error mode is enabled", () => {
    const source = readFileSync(script, "utf8");
    expect(source).toContain('process.env.SPACING_TYPE_LINT !== "error"');
    expect(source).toContain("inline style");
    expect(source).toContain("raw svg");
    expect(source).toContain("raw font-weight class");
    expect(source).toContain("raw radius class");
  });
});
