process.env.BUSYBOY_TEST_AUTH = "1";
process.env.BUSYBOY_AGENT_PROVIDER = "mock";
process.env.VITEST = "true";
(process.env as Record<string, string | undefined>).NODE_ENV = "test";
process.env.ALLOWED_EMAILS = "tester@example.com,other@example.com";
process.env.CRON_SECRET = "test-cron-secret";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-test-better-auth-secret";
process.env.BUSYBOY_PGLITE_MEMORY = "1";
process.env.BUSYBOY_ATTACHMENT_STORE = "local";
if (!process.env.BUSYBOY_ATTACHMENT_DIR?.startsWith(".attachments-test/")) {
  process.env.BUSYBOY_ATTACHMENT_DIR = ".attachments-test";
}
process.env.VAPID_PUBLIC_KEY =
  "BJDMiHAhDNQdSMnzlHDCAGmUN5ZoX465wtJ0z4ewVB455EkNFueGYzcl3gWZHriXDq9HwzpXjuW1_nCYZN0WoLo";
process.env.VAPID_PRIVATE_KEY = "3yZHnNtuIBCO-27NVvtLwKIdFRPtq3OxdhFfS4RSyAQ";
process.env.VAPID_SUBJECT = "mailto:test@busyboy.local";
process.env.GITHUB_APP_WEBHOOK_SECRET = "test-github-webhook-secret";

export function authedRequest(
  url: string,
  init: RequestInit & { userId?: string } = {},
) {
  const headers = new Headers(init.headers);
  headers.set("x-test-user-id", init.userId ?? "tester");
  headers.set("x-test-user-email", `${init.userId ?? "tester"}@example.com`);
  if (
    init.body &&
    !headers.has("content-type") &&
    !(init.body instanceof FormData)
  ) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, { ...init, headers });
}
