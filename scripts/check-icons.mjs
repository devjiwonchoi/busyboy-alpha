import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve("src");
const allowed = path.resolve("src/components/icons");
const glyphs = /[‹›×←→↓↑⌄✓]/;
const failures = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(tsx|jsx)$/.test(entry)) continue;
    if (full === allowed || full.startsWith(`${allowed}${path.sep}`)) continue;
    const text = readFileSync(full, "utf8");
    const rel = path.relative(process.cwd(), full);
    if (/<svg[\s>]/.test(text)) {
      failures.push(`${rel}: raw <svg> is only allowed in src/components/icons`);
    }
    if (glyphs.test(text)) {
      failures.push(`${rel}: text glyph used as an icon`);
    }
    if (/>\s*\+\s*</.test(text)) {
      failures.push(`${rel}: text plus used as an icon`);
    }
  }
}

walk(root);

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("Icon guard passed");
