import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve("src");
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|css)$/i;
const WARN_ONLY = process.env.SPACING_TYPE_LINT !== "error";

const SPACING_ARBITRARY =
  /(?:^|[\s"'`])(?:[\w-]+:)*(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-\[[^\]]+\]/g;
const TEXT_SIZE_ARBITRARY =
  /(?:^|[\s"'`])(?:[\w-]+:)*text-\[(?:length:)?[0-9.][^\]]*\]/g;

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
    SPACING_ARBITRARY.lastIndex = 0;
    TEXT_SIZE_ARBITRARY.lastIndex = 0;
    const spacingHits = [...line.matchAll(SPACING_ARBITRARY)].filter(
      (match) => !/env\(safe-area-inset-/.test(match[0]),
    );
    if (spacingHits.length > 0 || TEXT_SIZE_ARBITRARY.test(line)) {
      hits.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
    }
  }
}

if (hits.length > 0) {
  const header = WARN_ONLY
    ? `Warning: ${hits.length} raw p-/m-/gap-/text-[..] arbitrary value(s) in src. Use spacing and type tokens.`
    : "Raw p-/m-/gap-/text-[..] arbitrary values are not allowed in src. Use spacing and type tokens.";
  const log = WARN_ONLY ? console.warn : console.error;
  log(header);
  for (const hit of hits) log(hit);
  if (!WARN_ONLY) process.exit(1);
  process.exit(0);
}

console.log("No raw spacing or type arbitrary values in src.");
