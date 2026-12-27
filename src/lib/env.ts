import "server-only";

export function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

export function isTestAuthEnabled(): boolean {
  if (isProductionRuntime()) return false;
  return process.env.BUSYBOY_TEST_AUTH === "1";
}

export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  const allowlist = allowedEmails();
  if (allowlist.length === 0) return false;
  return allowlist.includes(email.trim().toLowerCase());
}

export function cronSecret(): string {
  return process.env.CRON_SECRET ?? "";
}

export function agentProviderName(): "mock" | "gateway" {
  if (process.env.BUSYBOY_AGENT_PROVIDER === "mock") return "mock";
  if (isTestAuthEnabled()) return "mock";
  if (
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_OIDC_TOKEN ||
    process.env.VERCEL === "1" ||
    isProductionRuntime()
  ) {
    return "gateway";
  }
  return "mock";
}

export function gatewayModel(): string {
  return process.env.BUSYBOY_MODEL ?? "openai/gpt-4.1-mini";
}
