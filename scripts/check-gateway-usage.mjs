import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const srcRoot = path.join(root, "src");

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
      continue;
    }
    if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

const offenders = [];
for (const file of walk(srcRoot)) {
  const source = fs.readFileSync(file, "utf8");
  const callsModel =
    /\b(?:generateText|streamText)\s*\(/.test(source) ||
    /import\s*\{[^}]*\b(?:generateText|streamText)\b/.test(source) ||
    /await import\(["']ai["']\)/.test(source);
  if (!callsModel) continue;
  const relative = path.relative(root, file);
  const usesGatewayModel = /\bgetGatewayModel\b/.test(source);
  const recordsUsage =
    /\brecordGenerateTextUsage\b/.test(source) ||
    /\brecordGatewayModelCall\b/.test(source);
  if (!usesGatewayModel) {
    offenders.push(`${relative}: model calls must go through getGatewayModel`);
  }
  if (!recordsUsage) {
    offenders.push(`${relative}: model calls must record usage`);
  }
}

const wrapper = fs.readFileSync(
  path.join(root, "src/lib/agent/gateway-provider.ts"),
  "utf8",
);
if (!wrapper.includes("recordGatewayModelCall") || !wrapper.includes("doStream")) {
  offenders.push(
    "src/lib/agent/gateway-provider.ts: getGatewayModel must record every doGenerate/doStream call",
  );
}
if (!wrapper.includes("assertSharedCreditForCurrentCall")) {
  offenders.push(
    "src/lib/agent/gateway-provider.ts: getGatewayModel must enforce the shared credit cap before each call",
  );
}

if (offenders.length > 0) {
  console.error("Gateway usage recording guard failed:");
  for (const offender of offenders) console.error(`- ${offender}`);
  process.exit(1);
}
