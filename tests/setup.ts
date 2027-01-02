import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach } from "vitest";
import { flushBackgroundWorkForTests } from "@/lib/schedule";

const TEST_ENV = {
  BUSYBOY_TEST_AUTH: "1",
  BUSYBOY_AGENT_PROVIDER: "mock",
  VITEST: "true",
  NODE_ENV: "test",
  ALLOWED_EMAILS: "tester@example.com,other@example.com",
  CRON_SECRET: "test-cron-secret",
  BUSYBOY_RECOVERY_BACKOFF_MS: "0",
  BUSYBOY_RECOVERY_MAX_ATTEMPTS: "3",
  BETTER_AUTH_SECRET: "test-better-auth-secret-test-better-auth-secret",
  BUSYBOY_PGLITE_MEMORY: "1",
  BUSYBOY_ATTACHMENT_STORE: "local",
} as const;

function applyTestEnv() {
  for (const [key, value] of Object.entries(TEST_ENV)) {
    (process.env as Record<string, string | undefined>)[key] = value;
  }
  const workerId = process.env.VITEST_WORKER_ID ?? "0";
  process.env.BUSYBOY_ATTACHMENT_DIR = path.join(
    ".attachments-test",
    `worker-${workerId}`,
  );
}

applyTestEnv();

afterEach(async () => {
  await flushBackgroundWorkForTests();
  const { resetChatReconcileForTests } = await import("@/lib/chat-reconcile");
  resetChatReconcileForTests();
  applyTestEnv();
  const { resetOwnerGatewayFundingForTests } = await import(
    "@/lib/owner-gateway-funding"
  );
  const { resetOwnerGatewayBudgetForTests } = await import(
    "@/lib/owner-gateway-budget"
  );
  resetOwnerGatewayFundingForTests();
  resetOwnerGatewayBudgetForTests();
});

afterAll(async () => {
  await flushBackgroundWorkForTests();
  const { resetDbForTests } = await import("@/lib/db/client");
  await resetDbForTests();
  const attachmentDir = process.env.BUSYBOY_ATTACHMENT_DIR;
  if (attachmentDir?.startsWith(".attachments-test")) {
    fs.rmSync(attachmentDir, { recursive: true, force: true });
  }
});
