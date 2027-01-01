import path from "node:path";
import { redactSecrets } from "../format-error";

/** Default cwd for Vercel managed sandbox images (`sandbox.cwd`). */
export const SANDBOX_DEFAULT_CWD = "/vercel";
/**
 * Fallback workspace when a session has not reported its clone path.
 * Git sources clone into `${sandbox.cwd}/<repo>`, not `/vercel/sandbox`.
 */
export const SANDBOX_WORKSPACE_ROOT = SANDBOX_DEFAULT_CWD;
/** Scratch dir for user attachments. Outside the cloned repo so they are never committed by accident. */
export const SANDBOX_ATTACHMENT_DIR = "/tmp/busyboy-attachments";
/** Scratch dir for preview servers, Playwright, and screenshots. Never exported into the PR. */
export const SANDBOX_PREVIEW_DIR = "/tmp/busyboy-preview";
export const MAX_ATTACHMENT_WRITE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_READ_BYTES = 4 * 1024 * 1024;
export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
export const MAX_SCREENSHOTS_PER_RUN = 6;
export const MAX_PATCH_CHARS = 64_000;
export const PREVIEW_INSTALL_TIMEOUT_MS = 180_000;
export const PREVIEW_START_TIMEOUT_MS = 60_000;
export const PREVIEW_SCREENSHOT_TIMEOUT_MS = 45_000;
export const PREVIEW_PORT = 4173;
export const BROWSER_PORT = 4174;
export const BROWSER_SESSION_TIMEOUT_MS = 180_000;
export const BROWSER_ACTION_TIMEOUT_MS = 45_000;
export const MAX_BROWSER_READ_CHARS = 8_000;
export const MAX_BROWSER_SELECTOR_CHARS = 400;
export const MAX_BROWSER_TYPE_CHARS = 2_000;
export const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;
export const DESKTOP_VIEWPORT = { width: 1280, height: 800 } as const;
export const MAX_SHELL_COMMAND_CHARS = 4_000;
export const MAX_FILE_PATH_CHARS = 512;
export const MAX_FILE_BYTES = 256_000;
export const MAX_READ_CHARS = 8_000;
export const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
export const MAX_GIT_TEXT_CHARS = 72;
export const MAX_PR_BODY_CHARS = 4_000;

const PACKAGE_REGISTRY_HOSTS = new Set([
  "registry.npmjs.org",
  "*.npmjs.org",
  "registry.yarnpkg.com",
  "repo.yarnpkg.com",
]);

type SandboxNetworkRule = [] | Array<{ forwardURL: string }>;

type SandboxNetworkPolicy = {
  allow: Record<string, SandboxNetworkRule>;
};

export function isPackageRegistryHost(host: string): boolean {
  return PACKAGE_REGISTRY_HOSTS.has(host);
}

/** Download-only npm/yarn proxy. The sandbox firewall forwards registry traffic here. */
export function sandboxNpmProxyUrl(): string {
  const configured = process.env.BUSYBOY_SANDBOX_NPM_PROXY_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (productionHost) {
    const host = productionHost.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return `https://${host}/api/sandbox/npm-registry`;
  }
  return "https://busyboy-alpha.vercel.app/api/sandbox/npm-registry";
}

function allowlistedPolicy(hosts: readonly string[]): SandboxNetworkPolicy {
  const allow: SandboxNetworkPolicy["allow"] = {};
  const proxyUrl = sandboxNpmProxyUrl();
  for (const host of hosts) {
    // Registry hosts can publish. Forward every registry request to a proxy
    // that allows GET/HEAD only. Method matchers on the registry previously
    // returned 403 for npm downloads, so the proxy enforces the write block.
    // Other allowlisted hosts stay on SNI pass-through: git clone and HTTPS
    // apt need that path, and those hosts are not package publish endpoints.
    allow[host] = isPackageRegistryHost(host) ? [{ forwardURL: proxyUrl }] : [];
  }
  return { allow };
}

/**
 * Trusted setup hosts: clone the repo and install Playwright before the
 * model receives shell. Shared cloud-storage hosts are never allowed.
 */
export const SANDBOX_SETUP_NETWORK_HOSTS = [
  "registry.npmjs.org",
  "*.npmjs.org",
  "registry.yarnpkg.com",
  "repo.yarnpkg.com",
  "github.com",
  "codeload.github.com",
  "*.githubusercontent.com",
  "cdn.playwright.dev",
  "playwright.azureedge.net",
  "playwright.download.prss.microsoft.com",
  "archive.ubuntu.com",
  "security.ubuntu.com",
  "ports.ubuntu.com",
  "esm.ubuntu.com",
  "deb.debian.org",
  "security.debian.org",
  "nodejs.org",
  "*.nodejs.org",
] as const;

/**
 * After trusted setup, model-directed commands keep package and OS hosts only.
 * Shared storage and browser-download hosts stay closed so a private worker
 * cannot upload memories or attachments to an attacker-owned bucket.
 */
export const SANDBOX_WORKER_NETWORK_HOSTS = [
  "registry.npmjs.org",
  "*.npmjs.org",
  "registry.yarnpkg.com",
  "repo.yarnpkg.com",
  "archive.ubuntu.com",
  "security.ubuntu.com",
  "ports.ubuntu.com",
  "esm.ubuntu.com",
  "deb.debian.org",
  "security.debian.org",
  "nodejs.org",
  "*.nodejs.org",
] as const;

/** Setup keeps git/apt reachable and sends registry traffic through the download-only proxy. */
export const SANDBOX_SETUP_NETWORK_POLICY = allowlistedPolicy(
  SANDBOX_SETUP_NETWORK_HOSTS,
);

/** Worker registry traffic stays download-only; publish and other writes are rejected by the proxy. */
export const SANDBOX_WORKER_NETWORK_POLICY = allowlistedPolicy(
  SANDBOX_WORKER_NETWORK_HOSTS,
);

const BROWSER_BLOCKED_SUBNETS = [
  "10.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "fc00::/7",
  "fe80::/10",
] as const;

/**
 * Preview verification runs in its own sandbox. After trusted Playwright setup,
 * Chromium may reach only the pull request preview host. Private and metadata
 * subnets stay denied. The worker sandbox policy is never replaced with this.
 */
export function sandboxPreviewNetworkPolicy(previewUrl: string): SandboxNetworkPolicy & {
  subnets: { deny: string[] };
} {
  const host = new URL(previewUrl).hostname.trim().toLowerCase();
  if (!host) {
    throw new Error("Preview URL host is required");
  }
  return {
    allow: { [host]: [] },
    subnets: { deny: [...BROWSER_BLOCKED_SUBNETS] },
  };
}

const GITHUB_SEGMENT = /^[A-Za-z0-9_.-]+$/;
export const GITHUB_REPO_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_REPO_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/;
const BRANCH_NAME = /^busyboy\/task-[A-Za-z0-9]{1,40}$/;
const EXISTING_BRANCH_NAME = /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/;
const BLOCKED_PUBLISH_BRANCHES = new Set(["main", "master", "HEAD"]);
const SAFE_ARGV_CMD = /^[A-Za-z0-9._+-]+$/;
const SAFE_ARGV_ARG = /^[^\0]*$/;

export type GithubRepoRef = {
  owner: string;
  repo: string;
};

export class SandboxSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxSecurityError";
  }
}

export function redactSandboxText(value: string): string {
  return redactSecrets(value);
}

export function truncateSandboxText(value: string, max = MAX_READ_CHARS): string {
  const redacted = redactSandboxText(value);
  if (redacted.length <= max) return redacted;
  return `${redacted.slice(0, max)}\n…[truncated ${redacted.length - max} chars]`;
}

export function normalizeSandboxCwd(cwd: string | null | undefined): string {
  const trimmed = typeof cwd === "string" ? cwd.trim() : "";
  if (!trimmed || trimmed.includes("\0") || !trimmed.startsWith("/")) {
    return SANDBOX_DEFAULT_CWD;
  }
  const normalized = path.posix.normalize(trimmed).replace(/\/+$/, "");
  return normalized || SANDBOX_DEFAULT_CWD;
}

export function sandboxCloneWorkspaceRoot(
  sandboxCwd: string,
  repoName: string,
): string {
  const cwd = normalizeSandboxCwd(sandboxCwd);
  if (!GITHUB_SEGMENT.test(repoName) || repoName === "." || repoName === "..") {
    throw new SandboxSecurityError("Repository clone directory is invalid");
  }
  return path.posix.join(cwd, repoName);
}

export function resolveScratchAttachmentPath(filename: string): string {
  if (typeof filename !== "string" || !filename.trim()) {
    throw new SandboxSecurityError("Attachment filename is required");
  }
  if (filename.includes("\0") || filename.includes("/") || filename.includes("\\")) {
    throw new SandboxSecurityError("Attachment filename is invalid");
  }
  if (filename.includes("..") || filename.length > MAX_FILE_PATH_CHARS) {
    throw new SandboxSecurityError("Attachment filename is invalid");
  }
  if (!/^[A-Za-z0-9._-]+$/.test(filename)) {
    throw new SandboxSecurityError("Attachment filename is invalid");
  }
  return path.posix.join(SANDBOX_ATTACHMENT_DIR, filename);
}

export function resolveScratchPreviewPath(filename: string): string {
  if (typeof filename !== "string" || !filename.trim()) {
    throw new SandboxSecurityError("Preview filename is required");
  }
  if (filename.includes("\0") || filename.includes("/") || filename.includes("\\")) {
    throw new SandboxSecurityError("Preview filename is invalid");
  }
  if (filename.includes("..") || filename.length > MAX_FILE_PATH_CHARS) {
    throw new SandboxSecurityError("Preview filename is invalid");
  }
  if (!/^[A-Za-z0-9._-]+$/.test(filename)) {
    throw new SandboxSecurityError("Preview filename is invalid");
  }
  return path.posix.join(SANDBOX_PREVIEW_DIR, filename);
}

export function resolveReadableSandboxPath(
  input: string,
  workspaceRoot = SANDBOX_WORKSPACE_ROOT,
): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new SandboxSecurityError("File path is required");
  }
  if (input.includes("\0")) {
    throw new SandboxSecurityError("File path contains a null byte");
  }
  if (input.length > MAX_FILE_PATH_CHARS) {
    throw new SandboxSecurityError("File path is too long");
  }
  if (input.split(/[\\/]/).includes("..")) {
    throw new SandboxSecurityError("File path cannot contain '..'");
  }
  const normalized = path.posix.normalize(input.startsWith("/") ? input : input);
  if (
    normalized === SANDBOX_ATTACHMENT_DIR ||
    normalized.startsWith(`${SANDBOX_ATTACHMENT_DIR}/`)
  ) {
    const relative = normalized.slice(SANDBOX_ATTACHMENT_DIR.length + 1);
    if (!relative || relative.includes("/")) {
      throw new SandboxSecurityError("Attachment path is invalid");
    }
    return resolveScratchAttachmentPath(relative);
  }
  return resolveSandboxPath(input, workspaceRoot);
}

export function resolvePreviewRoute(input: string | null | undefined): string {
  const value = (input ?? "/").trim() || "/";
  if (value.includes("\0") || value.includes("\\") || value.includes("://")) {
    throw new SandboxSecurityError("Preview route must be a path on the local dev server");
  }
  if (!value.startsWith("/") || value.startsWith("//")) {
    throw new SandboxSecurityError("Preview route must start with /");
  }
  if (value.split(/[\\/]/).includes("..")) {
    throw new SandboxSecurityError("Preview route cannot contain '..'");
  }
  if (value.length > 512) {
    throw new SandboxSecurityError("Preview route is too long");
  }
  if (!/^\/[A-Za-z0-9._~!$&'()*+,;=:@/?%-]*$/.test(value)) {
    throw new SandboxSecurityError("Preview route contains unsupported characters");
  }
  return value;
}

export function resolveSandboxPath(
  input: string,
  workspaceRoot = SANDBOX_WORKSPACE_ROOT,
): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new SandboxSecurityError("File path is required");
  }
  if (input.includes("\0")) {
    throw new SandboxSecurityError("File path contains a null byte");
  }
  if (input.length > MAX_FILE_PATH_CHARS) {
    throw new SandboxSecurityError("File path is too long");
  }
  if (input.split(/[\\/]/).includes("..")) {
    throw new SandboxSecurityError("File path cannot contain '..'");
  }

  const root = normalizeSandboxCwd(workspaceRoot);
  const candidate = input.startsWith("/")
    ? input
    : path.posix.join(root, input);
  const normalized = path.posix.normalize(candidate);
  if (normalized !== root && !normalized.startsWith(`${root}/`)) {
    throw new SandboxSecurityError(`File path must stay inside ${root}`);
  }
  return normalized;
}

export function assertSafeShellCommand(command: string): string {
  if (typeof command !== "string" || !command.trim()) {
    throw new SandboxSecurityError("Shell command is required");
  }
  if (command.includes("\0")) {
    throw new SandboxSecurityError("Shell command contains a null byte");
  }
  if (command.length > MAX_SHELL_COMMAND_CHARS) {
    throw new SandboxSecurityError("Shell command is too long");
  }
  return command;
}

export function assertSafeArgv(cmd: string, args: string[]): void {
  if (!SAFE_ARGV_CMD.test(cmd)) {
    throw new SandboxSecurityError("Command name is not allowed");
  }
  for (const arg of args) {
    if (!SAFE_ARGV_ARG.test(arg)) {
      throw new SandboxSecurityError("Command argument contains a null byte");
    }
  }
}

export function assertSafeFileContent(content: string): string {
  if (typeof content !== "string") {
    throw new SandboxSecurityError("File content must be a string");
  }
  if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) {
    throw new SandboxSecurityError("File content exceeds the sandbox write cap");
  }
  return content;
}

export function parseGithubRepoFullName(value: string): GithubRepoRef {
  if (typeof value !== "string" || value.includes("\0") || value.includes("@")) {
    throw new SandboxSecurityError("Repository name is not allowed");
  }
  const trimmed = value.trim();
  if (!GITHUB_REPO_FULL_NAME.test(trimmed)) {
    throw new SandboxSecurityError("Repository must be owner/repo");
  }
  const [owner, repo] = trimmed.split("/");
  if (
    !owner ||
    !repo ||
    owner === "." ||
    owner === ".." ||
    repo === "." ||
    repo === ".." ||
    !GITHUB_SEGMENT.test(owner) ||
    !GITHUB_SEGMENT.test(repo)
  ) {
    throw new SandboxSecurityError("Repository must be owner/repo");
  }
  return { owner, repo };
}

export function githubRepoFullName(repo: GithubRepoRef): string {
  return `${repo.owner}/${repo.repo}`;
}

export function githubHttpsRepoUrl(repo: GithubRepoRef): string {
  return `https://github.com/${repo.owner}/${repo.repo}.git`;
}

const GITHUB_URL_IN_TEXT =
  /(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?=$|[^A-Za-z0-9_./-])/i;
const NAMED_REPO_IN_TEXT =
  /\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\s*(?:레포지토리|레포|repository|repo)\b/i;
const LEADING_REPO_IN_TEXT = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\b/;

export function extractGithubRepoFullName(text: string): string | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const urlMatch = text.match(GITHUB_URL_IN_TEXT);
  if (urlMatch?.[1] && urlMatch[2]) {
    try {
      return githubRepoFullName(
        parseGithubRepoFullName(`${urlMatch[1]}/${urlMatch[2].replace(/\.git$/i, "")}`),
      );
    } catch {
      // Keep scanning for a stricter owner/repo mention.
    }
  }
  const named = text.match(NAMED_REPO_IN_TEXT) ?? text.match(LEADING_REPO_IN_TEXT);
  if (named?.[1]) {
    try {
      return githubRepoFullName(parseGithubRepoFullName(named[1]));
    } catch {
      return null;
    }
  }
  return null;
}

export function parseGithubHttpsRepo(url: string): GithubRepoRef {
  if (typeof url !== "string" || url.includes("\0") || url.includes("@")) {
    throw new SandboxSecurityError("Repository URL is not allowed");
  }
  const match = url.trim().match(GITHUB_REPO_URL);
  const owner = match?.[1];
  const repo = match?.[2];
  if (
    !owner ||
    !repo ||
    owner === "." ||
    owner === ".." ||
    repo === "." ||
    repo === ".." ||
    !GITHUB_SEGMENT.test(owner) ||
    !GITHUB_SEGMENT.test(repo)
  ) {
    throw new SandboxSecurityError(
      "Repository URL must be https://github.com/<owner>/<repo>",
    );
  }
  return { owner, repo };
}

export function githubCloneUrl(repo: GithubRepoRef): string {
  return `https://github.com/${repo.owner}/${repo.repo}.git`;
}

export function githubWriteAccessUnavailable(
  fullName: string,
  reason: string,
): string {
  const cleaned = reason.replace(/\s+/g, " ").trim() || "no write token was available";
  return `GitHub write access for ${fullName} is not available: ${cleaned}`;
}

export function githubPullsApiUrl(repo: GithubRepoRef): string {
  return `https://api.github.com/repos/${repo.owner}/${repo.repo}/pulls`;
}

export function isAllowedGithubPullUrl(
  url: string,
  repo: GithubRepoRef,
): boolean {
  return new RegExp(
    `^https://github\\.com/${repo.owner}/${repo.repo}/pull/[0-9]+$`,
  ).test(url);
}

export function sandboxBranchName(taskId: string): string {
  const shortId = taskId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12);
  const branch = `busyboy/task-${shortId || "task"}`;
  if (!BRANCH_NAME.test(branch)) {
    throw new SandboxSecurityError("Generated branch name is invalid");
  }
  return branch;
}

export function assertSafeBranchName(branch: string): string {
  if (!BRANCH_NAME.test(branch)) {
    throw new SandboxSecurityError("Branch name is invalid");
  }
  return branch;
}

export function assertPublishableBranchName(
  branch: string,
  options?: { allowExisting?: boolean; defaultBranch?: string },
): string {
  const value = branch.trim();
  const defaultBranch = options?.defaultBranch?.trim() ?? "";
  if (
    BLOCKED_PUBLISH_BRANCHES.has(value) ||
    (defaultBranch && value === defaultBranch)
  ) {
    throw new SandboxSecurityError("Branch name is invalid");
  }
  if (BRANCH_NAME.test(value)) return value;
  if (
    options?.allowExisting &&
    EXISTING_BRANCH_NAME.test(value) &&
    !value.includes("..") &&
    !value.includes("//") &&
    !value.endsWith("/") &&
    !value.endsWith(".lock")
  ) {
    return value;
  }
  throw new SandboxSecurityError("Branch name is invalid");
}

export function sanitizeGitText(value: string, max = MAX_GIT_TEXT_CHARS): string {
  const cleaned = redactSandboxText(value)
    .replace(/[\0\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  if (!cleaned) {
    throw new SandboxSecurityError("Git text is empty after sanitizing");
  }
  return cleaned;
}

export function sanitizePrBody(value: string): string {
  return truncateSandboxText(value.replace(/\0/g, ""), MAX_PR_BODY_CHARS);
}
