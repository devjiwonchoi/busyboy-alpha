import { defineConfig, devices } from "@playwright/test";

const suite = process.env.PLAYWRIGHT_SUITE === "auth" ? "auth" : "mobile";
const isAuthSuite = suite === "auth";
const port = isAuthSuite ? 3001 : 3000;
const pgliteDir = isAuthSuite ? ".pglite-e2e-auth" : ".pglite-e2e-mobile";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: isAuthSuite ? /auth\.spec\.ts/ : /(mobile|github|z-connectors)\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: isAuthSuite ? "auth-chrome" : "mobile-chrome",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: isAuthSuite
      ? `rm -rf ${pgliteDir} && pnpm exec tsx scripts/seed-e2e-user.ts && pnpm dev --port ${port} --hostname 127.0.0.1`
      : `rm -rf ${pgliteDir} && pnpm dev --port ${port} --hostname 127.0.0.1`,
    url: isAuthSuite ? `${baseURL}/sign-in` : baseURL,
    reuseExistingServer: isAuthSuite ? false : !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      BUSYBOY_TEST_AUTH: isAuthSuite ? "0" : "1",
      BUSYBOY_AGENT_PROVIDER: "mock",
      BUSYBOY_PGLITE_DIR: pgliteDir,
      BUSYBOY_PGLITE_MEMORY: "",
      DATABASE_URL: "",
      ALLOWED_EMAILS: "tester@example.com,other@example.com",
      CRON_SECRET: "test-cron-secret",
      BETTER_AUTH_SECRET: "test-better-auth-secret-test-better-auth-secret",
      BUSYBOY_SKIP_GATEWAY_KEY_VERIFY: "1",
      BETTER_AUTH_URL: baseURL,
      NODE_ENV: "development",
      GITHUB_TOKEN: "",
      GITHUB_APP_ID: "",
      GITHUB_APP_PRIVATE_KEY: "",
      GITHUB_APP_SLUG: "",
      BUSYBOY_CONNECTOR_MOCK: "1",
      SLACK_CLIENT_ID: "",
      SLACK_CLIENT_SECRET: "",
    },
  },
});
