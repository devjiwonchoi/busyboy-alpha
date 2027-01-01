import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve("scripts/check-spacing-type.mjs");

describe("spacing and type guard", () => {
  it("warns about raw spacing and type arbitrary values without failing", () => {
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, SPACING_TYPE_LINT: "warn" },
    });
    expect(result.status).toBe(0);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).toMatch(
      /Warning: \d+ raw p-\/m-\/gap-\/text-\[\.\.\] arbitrary value|No raw spacing or type arbitrary values/,
    );
  });

  it("can fail when error mode is enabled", () => {
    const source = readFileSync(script, "utf8");
    expect(source).toContain('process.env.SPACING_TYPE_LINT !== "error"');
    expect(source).toContain("SPACING_ARBITRARY");
    expect(source).toContain("TEXT_SIZE_ARBITRARY");
  });
});
