import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve("src");
const UI_ROOT = path.resolve("src/ui");
const TEXT_FILE = /\.(?:[cm]?[jt]sx?)$/i;
const OVERFLOW_Y_CLASS = /(?:^|[\s"'`])(?:[\w-]+:)*overflow-y-[\w./[\]-]+/g;

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
      continue;
    }
    if (TEXT_FILE.test(entry.name)) files.push(full);
  }
  return files;
}

const hits = [];
for (const file of walk(SRC_ROOT)) {
  if (file === UI_ROOT || file.startsWith(`${UI_ROOT}${path.sep}`)) continue;
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    OVERFLOW_Y_CLASS.lastIndex = 0;
    if (OVERFLOW_Y_CLASS.test(line)) {
      hits.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
    }
  }
}

if (hits.length > 0) {
  console.error("overflow-y-* classes are only allowed in src/ui. Use the shared page-body or chat-stream scroller.");
  for (const hit of hits) console.error(hit);
  process.exit(1);
}

console.log("No overflow-y-* classes outside src/ui.");
