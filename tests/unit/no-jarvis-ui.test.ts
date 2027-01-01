import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve("src");
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|css|json|md|html|txt)$/i;

function walk(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
      continue;
    }
    if (TEXT_FILE.test(entry)) files.push(full);
  }
  return files;
}

describe("assistant name", () => {
  it("does not leave a user-visible Jarvis string in src", () => {
    const hits: string[] = [];
    for (const file of walk(SRC_ROOT)) {
      const text = readFileSync(file, "utf8");
      if (/jarvis/i.test(text)) {
        hits.push(path.relative(process.cwd(), file));
      }
    }
    expect(hits).toEqual([]);
  });
});
