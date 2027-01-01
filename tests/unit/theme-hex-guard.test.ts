import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve("src");
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|css)$/i;
const HEX_CLASS =
  /(?:^|[\s"'`])(?:[\w-]+:)*(?:bg|text|border|from|to|via|ring|fill|stroke|outline|decoration|shadow|accent|caret|divide|placeholder)-\[#[0-9a-fA-F]{3,8}\]/;

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
      continue;
    }
    if (TEXT_FILE.test(entry)) files.push(full);
  }
  return files;
}

describe("theme hex guard", () => {
  it("rejects arbitrary hex color classes in src", () => {
    const hits: string[] = [];
    for (const file of walk(SRC_ROOT)) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, index) => {
        if (HEX_CLASS.test(line)) {
          hits.push(`${path.relative(process.cwd(), file)}:${index + 1}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
});
