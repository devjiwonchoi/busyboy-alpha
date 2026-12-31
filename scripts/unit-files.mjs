import fs from "node:fs";
import path from "node:path";

export function listUnitFiles() {
  const files = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full === path.join("tests", "integration")) continue;
        walk(full);
        continue;
      }
      if (entry.name.endsWith(".test.ts")) files.push(full);
    }
  }

  walk("tests");
  walk("src");
  files.sort();
  return files;
}
