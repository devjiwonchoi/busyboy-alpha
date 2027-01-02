import { generateKeyPairSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const e2eGithubAppPrivateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

const requested = process.env.PLAYWRIGHT_SUITE;
const suite =
  requested === "auth" ||
  requested === "attachments" ||
  requested === "upgrade" ||
  requested === "upgrade-base" ||
  requested === "visual"
    ? requested
    : "mobile";
const isAuthSuite = suite === "auth";
const isAttachmentSuite = suite === "attachments";
const isUpgradeSuite = suite === "upgrade";
const isUpgradeBaseSuite = suite === "upgrade-base";
const isVisualSuite = suite === "visual";
const shard = Number(process.env.PLAYWRIGHT_SHARD || "0");
const shardSuffix = Number.isInteger(shard) && shard > 0 ? `-${shard}` : "";
const port = isAuthSuite
  ? 3001
  : isAttachmentSuite
    ? 3002
    : isUpgradeSuite
      ? 3003
      : isUpgradeBaseSuite
        ? 3004
        : isVisualSuite
          ? 3005
          : Number.isInteger(shard) && shard > 0
            ? 3100 + shard
            : 3000;
const pgliteDir = isAuthSuite
  ? ".pglite-e2e-auth"
  : isAttachmentSuite
    ? ".pglite-e2e-attachments"
    : isUpgradeSuite
      ? ".pglite-e2e-upgrade"
      : isVisualSuite
        ? ".pglite-e2e-visual"
        : `.pglite-e2e-mobile${shardSuffix}`;
const attachmentDir = isAuthSuite
  ? ".attachments-e2e-auth"
  : isAttachmentSuite
    ? ".attachments-e2e-attachments"
    : isUpgradeSuite
      ? ".attachments-e2e-upgrade"
      : isVisualSuite
        ? ".attachments-e2e-visual"
        : `.attachments-e2e-mobile${shardSuffix}`;
const baseURL = isUpgradeBaseSuite
  ? process.env.UPGRADE_BASE_URL?.trim() || `http://127.0.0.1:${port}`
  : `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/evals/**"],
  testMatch: isAuthSuite
    ? /auth\.spec\.ts/
    : isAttachmentSuite
      ? /attachments\.spec\.ts/
      : isUpgradeSuite
        ? /upgrade\.spec\.ts/
        : isUpgradeBaseSuite
          ? /upgrade-base\.spec\.ts/
          : isVisualSuite
            ? /(visual|layout-prototype)\.spec\.ts/
            : /(mobile|github|z-connectors|z-core-flow|z-legacy-plan|loop|projects|web-search|notifications|harness|design-rules|scroll-containers|layout-column|tasks|tasks-lifecycle|redesign|detail-screens|shared-credit|non-repo-github|overlapping-plans|stale-reply|research|non-repo-deliverable|gateway-credit|settings-usage|settings-difficulty)\.spec\.ts/,
  fullyParallel: !(isAuthSuite || isUpgradeSuite || isUpgradeBaseSuite || isVisualSuite),
  workers: isAuthSuite || isUpgradeSuite || isUpgradeBaseSuite || isVisualSuite ? 1 : 2,
  timeout: isVisualSuite ? 300_000 : 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  snapshotPathTemplate: isVisualSuite
    ? "{testDir}/visual/goldens/{arg}{ext}"
    : undefined,
  updateSnapshots: "none",
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    deviceScaleFactor: isVisualSuite ? 1 : undefined,
  },
  projects: [
    {
      name: isAuthSuite
        ? "auth-chrome"
        : isAttachmentSuite
          ? "attachments-chrome"
          : isUpgradeSuite
            ? "upgrade-chrome"
            : isUpgradeBaseSuite
              ? "upgrade-base-chrome"
              : isVisualSuite
                ? "visual-chrome"
                : "mobile-chrome",
      use: isVisualSuite
        ? {
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 1,
          }
        : {
            ...devices["Pixel 5"],
            viewport: { width: 390, height: 844 },
          },
    },
  ],
  webServer: isUpgradeBaseSuite
    ? undefined
    : {
        command: isAuthSuite
          ? `rm -rf ${pgliteDir} ${attachmentDir} && pnpm exec tsx scripts/seed-e2e-user.ts && node scripts/e2e-dev-server.mjs --port ${port} --ready /sign-in --ready-port ${port + 1000}`
          : isUpgradeSuite
            ? `rm -rf ${pgliteDir} ${attachmentDir} && pnpm exec tsx scripts/seed-e2e-upgrade.ts && node scripts/e2e-dev-server.mjs --port ${port} --ready /sign-in --ready-port ${port + 1000}`
            : `rm -rf ${pgliteDir} ${attachmentDir} && node scripts/e2e-dev-server.mjs --port ${port} --ready / --ready-port ${port + 1000}`,
        url:
          process.env.CI || isAuthSuite || isUpgradeSuite
            ? `http://127.0.0.1:${port + 1000}/`
            : baseURL,
        reuseExistingServer: isAuthSuite || isUpgradeSuite ? false : !process.env.CI,
        timeout: 120_000,
        env: {
          ...process.env,
          BUSYBOY_TEST_AUTH: isAuthSuite || isUpgradeSuite ? "0" : "1",
          BUSYBOY_AGENT_PROVIDER: "mock",
          BUSYBOY_PGLITE_DIR: pgliteDir,
          BUSYBOY_ATTACHMENT_STORE: "local",
          BUSYBOY_ATTACHMENT_DIR: attachmentDir,
          BUSYBOY_PGLITE_MEMORY: "",
          DATABASE_URL: "",
          ALLOWED_EMAILS: "tester@example.com,other@example.com,password@example.com",
          CRON_SECRET: "test-cron-secret",
          BUSYBOY_TASK_STALL_MS: "8000",
          BUSYBOY_RECOVERY_BACKOFF_MS: "0",
          BUSYBOY_RECOVERY_MAX_ATTEMPTS: "3",
          BETTER_AUTH_SECRET: "test-better-auth-secret-test-better-auth-secret",
          BUSYBOY_SKIP_GATEWAY_KEY_VERIFY: "1",
          BETTER_AUTH_URL: baseURL,
          NODE_ENV: "development",
          GITHUB_TOKEN: "",
          GITHUB_APP_ID: "1",
          GITHUB_APP_PRIVATE_KEY: e2eGithubAppPrivateKey,
          GITHUB_APP_SLUG: "busyboy-e2e",
          GITHUB_APP_CLIENT_ID: "e2e-github-client",
          GITHUB_APP_CLIENT_SECRET: "e2e-github-client-secret",
          BUSYBOY_CONNECTOR_MOCK: "1",
          BUSYBOY_GITHUB_MOCK: "1",
          GITHUB_APP_WEBHOOK_SECRET: "test-github-webhook-secret",
          SLACK_CLIENT_ID: "",
          SLACK_CLIENT_SECRET: "",
          VAPID_PUBLIC_KEY:
            "BJDMiHAhDNQdSMnzlHDCAGmUN5ZoX465wtJ0z4ewVB455EkNFueGYzcl3gWZHriXDq9HwzpXjuW1_nCYZN0WoLo",
          VAPID_PRIVATE_KEY: "3yZHnNtuIBCO-27NVvtLwKIdFRPtq3OxdhFfS4RSyAQ",
          VAPID_SUBJECT: "mailto:test@busyboy.local",
          NODE_TLS_REJECT_UNAUTHORIZED: "0",
        },
      },
});
