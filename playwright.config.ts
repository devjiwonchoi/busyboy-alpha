import { defineConfig, devices } from "@playwright/test";

const port = 3000;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 390, height: 844 },
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-chrome",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: "pnpm dev --port 3000 --hostname 127.0.0.1",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      BUSYBOY_TEST_AUTH: "1",
      BUSYBOY_AGENT_PROVIDER: "mock",
      ALLOWED_EMAILS: "tester@example.com,other@example.com",
      CRON_SECRET: "test-cron-secret",
      BETTER_AUTH_SECRET: "test-better-auth-secret-test-better-auth-secret",
      BETTER_AUTH_URL: "http://127.0.0.1:3000",
      NODE_ENV: "development",
    },
  },
});
