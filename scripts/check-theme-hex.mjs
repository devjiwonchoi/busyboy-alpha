import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve("src");
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|css)$/i;
const HEX_CLASS =
  /(?:^|[\s"'`])(?:[\w-]+:)*(?:bg|text|border|from|to|via|ring|fill|stroke|outline|decoration|shadow|accent|caret|divide|placeholder)-\[#[0-9a-fA-F]{3,8}\]/g;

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
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    HEX_CLASS.lastIndex = 0;
    if (HEX_CLASS.test(line)) {
      hits.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
    }
  }
}

if (hits.length > 0) {
  console.error("Arbitrary hex color classes are not allowed in src. Use --ui-* theme tokens.");
  for (const hit of hits) console.error(hit);
  process.exit(1);
}

console.log("No arbitrary hex color classes in src.");
