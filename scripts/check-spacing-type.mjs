import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve("src");
const TEXT_FILE = /\.(?:tsx|ts|css)$/i;
const WARN_ONLY = process.env.SPACING_TYPE_LINT !== "error";
const FEATURE_SKIP = `${path.sep}ui${path.sep}`;

const RULES = [
  {
    name: "raw spacing class",
    pattern:
      /(?:^|[\s"'`])(?:[\w-]+:)*(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-(?:\d|\[)/g,
  },
  {
    name: "raw type size class",
    pattern:
      /(?:^|[\s"'`])(?:[\w-]+:)*text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[^\]]+\])/g,
  },
  {
    name: "raw font-weight class",
    pattern:
      /(?:^|[\s"'`])(?:[\w-]+:)*font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black)/g,
  },
  {
    name: "raw radius class",
    pattern: /(?:^|[\s"'`])(?:[\w-]+:)*rounded(?:-[a-z0-9[\].]+)?(?![A-Za-z])/g,
  },
  {
    name: "arbitrary value",
    pattern: /(?:^|[\s"'`])(?:[\w-]+:)*[\w-]+-\[[^\]]+\]/g,
  },
  {
    name: "hex color",
    pattern: /#[0-9a-fA-F]{3,8}\b/g,
  },
  {
    name: "inline style",
    pattern: /\bstyle=\{\{/g,
  },
  {
    name: "raw svg",
    pattern: /<svg[\s>]/g,
  },
];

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

function isFeatureFile(file) {
  return !file.includes(FEATURE_SKIP);
}

const hits = [];
for (const file of walk(SRC_ROOT)) {
  if (!isFeatureFile(file)) continue;
  if (file.includes(`${path.sep}.well-known${path.sep}`)) continue;
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(line)) {
        hits.push(
          `${path.relative(process.cwd(), file)}:${i + 1}: ${rule.name}: ${line.trim()}`,
        );
      }
    }
  }
}

if (hits.length > 0) {
  const header = WARN_ONLY
    ? `Warning: ${hits.length} design-system offender(s) in feature code. Compose Page, Section, Row, Stack, Text, Icon, and Button.`
    : "Design-system offenders are not allowed in feature code. Compose Page, Section, Row, Stack, Text, Icon, and Button.";
  const log = WARN_ONLY ? console.warn : console.error;
  log(header);
  for (const hit of hits) log(hit);
  if (!WARN_ONLY) process.exit(1);
  process.exit(0);
}

console.log("No design-system offenders in feature code.");
