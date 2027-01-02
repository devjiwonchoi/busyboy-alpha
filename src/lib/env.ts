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
  if (process.env.BUSYBOY_AGENT_PROVIDER === "gateway") return "gateway";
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

export const DEFAULT_TEXT_MODEL = "vercel/auto";

export function gatewayModel(): string {
  return process.env.BUSYBOY_MODEL?.trim() || DEFAULT_TEXT_MODEL;
}

export function sharedCreditModel(): string {
  return process.env.BUSYBOY_SHARED_MODEL?.trim() || DEFAULT_TEXT_MODEL;
}

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function isSandboxEnabled(): boolean {
  if (process.env.BUSYBOY_SANDBOX_ENABLED === "1") return true;
  if (process.env.BUSYBOY_SANDBOX_ENABLED === "0") return false;
  if (agentProviderName() === "mock") return false;
  return process.env.VERCEL === "1";
}

export function getSandboxMaxSteps(): number {
  return parseClampedInt(process.env.BUSYBOY_SANDBOX_MAX_STEPS, 16, 1, 20);
}

export function getSandboxTimeoutMs(): number {
  return parseClampedInt(
    process.env.BUSYBOY_SANDBOX_TIMEOUT_MS,
    300_000,
    30_000,
    900_000,
  );
}

export function getDefaultRepoUrl(): string {
  const fallback = "https://github.com/devjiwonchoi/busyboy-alpha.git";
  const configured = process.env.BUSYBOY_DEFAULT_REPO?.trim() || fallback;
  if (
    !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(?:\.git)?$/.test(
      configured,
    ) ||
    configured.includes("@")
  ) {
    return fallback;
  }
  return configured.endsWith(".git") ? configured : `${configured}.git`;
}

export function getGithubToken(): string | null {
  return process.env.GITHUB_TOKEN?.trim() || null;
}

export function githubAppId(): string {
  return process.env.GITHUB_APP_ID?.trim() ?? "";
}

export function githubAppPrivateKey(): string {
  return process.env.GITHUB_APP_PRIVATE_KEY ?? "";
}

export function githubAppSlug(): string {
  return process.env.GITHUB_APP_SLUG?.trim() ?? "";
}

export function githubAppClientId(): string {
  return process.env.GITHUB_APP_CLIENT_ID?.trim() ?? "";
}

export function githubAppClientSecret(): string {
  return process.env.GITHUB_APP_CLIENT_SECRET?.trim() ?? "";
}

export function isGitHubAppConfigured(): boolean {
  return Boolean(
    githubAppId() &&
      githubAppPrivateKey().trim() &&
      githubAppSlug() &&
      githubAppClientId() &&
      githubAppClientSecret(),
  );
}

export function githubInstallStateSecret(): string {
  return process.env.BETTER_AUTH_SECRET?.trim() ?? "";
}

export function slackClientId(): string {
  return process.env.SLACK_CLIENT_ID?.trim() ?? "";
}

export function slackClientSecret(): string {
  return process.env.SLACK_CLIENT_SECRET?.trim() ?? "";
}

export function isSlackConnectorConfigured(): boolean {
  return Boolean(slackClientId() && slackClientSecret());
}

export function isConnectorMockEnabled(): boolean {
  if (isProductionRuntime()) return false;
  return process.env.BUSYBOY_CONNECTOR_MOCK === "1" || isTestAuthEnabled();
}

export function publicAppOrigin(request?: Request): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to the request origin when BETTER_AUTH_URL is invalid.
    }
  }
  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) {
    return `https://${vercel.replace(/^https?:\/\//, "")}`;
  }
  if (request) {
    return new URL(request.url).origin;
  }
  return "http://localhost:3000";
}
