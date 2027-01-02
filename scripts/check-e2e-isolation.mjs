import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const e2eDir = path.join(repoRoot, "e2e");
const isolatedSpecs = new Set([
  "attachments.spec.ts",
  "github.spec.ts",
  "harness.spec.ts",
  "design-rules.spec.ts",
  "scroll-containers.spec.ts",
  "layout-column.spec.ts",
  "loop.spec.ts",
  "mobile.spec.ts",
  "notifications.spec.ts",
  "projects.spec.ts",
  "detail-screens.spec.ts",
  "redesign.spec.ts",
  "shared-credit.spec.ts",
  "settings-usage.spec.ts",
  "settings-difficulty.spec.ts",
  "non-repo-github.spec.ts",
  "overlapping-plans.spec.ts",
  "stale-reply.spec.ts",
  "research.spec.ts",
  "non-repo-deliverable.spec.ts",
  "gateway-credit.spec.ts",
  "tasks.spec.ts",
  "tasks-lifecycle.spec.ts",
  "web-search.spec.ts",
  "z-connectors.spec.ts",
  "z-core-flow.spec.ts",
  "z-legacy-plan.spec.ts",
  "visual.spec.ts",
  "layout-prototype.spec.ts",
]);
const realAuthSpecs = new Set([
  "auth.spec.ts",
  "upgrade.spec.ts",
  "upgrade-base.spec.ts",
]);

const failures = [];

function fail(file, message) {
  failures.push(`${file}: ${message}`);
}

const specFiles = fs
  .readdirSync(e2eDir)
  .filter((name) => name.endsWith(".spec.ts"))
  .sort();

for (const name of specFiles) {
  if (!isolatedSpecs.has(name) && !realAuthSpecs.has(name)) {
    fail(name, "new e2e spec must be listed in scripts/check-e2e-isolation.mjs");
  }
}

for (const name of isolatedSpecs) {
  const file = path.join(e2eDir, name);
  if (!fs.existsSync(file)) {
    fail(name, "listed isolated spec is missing");
    continue;
  }
  const source = fs.readFileSync(file, "utf8");
  if (!/from\s+["']\.\/fixtures["']/.test(source)) {
    fail(name, 'must import { test, expect } from "./fixtures"');
  }
  if (
    /import\s+\{[^}]*\btest\b[^}]*\}\s+from\s+["']@playwright\/test["']/.test(source)
  ) {
    fail(name, 'must not import the raw Playwright test from "@playwright/test"');
  }
  if (/storageState/.test(source)) {
    fail(name, "must not use a shared Playwright storageState");
  }
  if (/["']x-test-user-id["']\s*:\s*["']tester["']/.test(source)) {
    fail(name, 'must not authenticate as the shared "tester" user');
  }
  if (/reset-state/.test(source) || /resetE2eUserState/.test(source)) {
    fail(name, "must not depend on shared-user reset helpers");
  }
}

for (const name of realAuthSpecs) {
  const file = path.join(e2eDir, name);
  if (!fs.existsSync(file)) {
    fail(name, "listed real-auth spec is missing");
    continue;
  }
  const source = fs.readFileSync(file, "utf8");
  if (/from\s+["']\.\/fixtures["']/.test(source)) {
    fail(name, "auth/upgrade specs must keep the real sign-in path");
  }
}

const helperFiles = [
  "approve-pending.ts",
  "nav.ts",
  "reset-state.ts",
  "fixtures.ts",
];
for (const name of helperFiles) {
  const file = path.join(e2eDir, name);
  if (!fs.existsSync(file)) continue;
  const source = fs.readFileSync(file, "utf8");
  if (name !== "fixtures.ts" && /["']x-test-user-id["']\s*:\s*["']tester["']/.test(source)) {
    fail(name, 'must not authenticate as the shared "tester" user');
  }
}

if (fs.existsSync(path.join(e2eDir, "reset-state.ts"))) {
  fail("reset-state.ts", "shared-user reset helper must stay deleted");
}

const chatApp = fs.readFileSync(path.join(repoRoot, "src/components/chat-app.tsx"), "utf8");
if (/x-test-user-id["']\s*=\s*["']tester["']/.test(chatApp) || /busyboy_test_user=tester/.test(chatApp)) {
  fail("src/components/chat-app.tsx", "test auth must use the signed-in test user, not hardcoded tester");
}

if (failures.length > 0) {
  console.error("E2E isolation guard failed:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `E2E isolation guard passed (${isolatedSpecs.size} isolated specs, ${realAuthSpecs.size} real-auth specs)`,
);
