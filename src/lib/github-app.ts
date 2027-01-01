import "server-only";

import {
  createHmac,
  createSign,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  githubAppClientId,
  githubAppClientSecret,
  githubAppId,
  githubAppPrivateKey,
  githubAppSlug,
  githubInstallStateSecret,
  getDefaultRepoUrl,
  getGithubToken,
  isGitHubAppConfigured,
} from "./env";
import { createScopedDb } from "./db/scoped";
import {
  githubRepoFullName,
  parseGithubHttpsRepo,
  parseGithubRepoFullName,
} from "./agent/sandbox-security";

export const GITHUB_INSTALL_STATE_COOKIE = "busyboy_github_install_state";
const STATE_TTL_MS = 10 * 60 * 1000;
const GITHUB_API = "https://api.github.com";
const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "busyboy-alpha",
  "X-GitHub-Api-Version": "2022-11-28",
} as const;

export type GithubAccountType = "User" | "Organization";

export type GithubInstallationRecord = {
  installationId: string;
  accountLogin: string;
  accountType: GithubAccountType;
};

export type GithubRepoSummary = {
  fullName: string;
  owner: string;
  repo: string;
  private: boolean;
  installationId: string | null;
  canPush: boolean;
};

export class GithubAppError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "GithubAppError";
    this.status = status;
  }
}

type FetchFn = typeof fetch;

function githubAppFetch(): FetchFn {
  return async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const { isGithubMockEnabled, mockGithubFetch } = await import("./github-mock");
    if (
      isGithubMockEnabled() &&
      (url.startsWith("https://api.github.com") ||
        url.startsWith("https://github.com/login/oauth/access_token"))
    ) {
      return mockGithubFetch(url, init);
    }
    return fetch(input, init);
  };
}

export function normalizeGithubAppPrivateKey(raw: string): string {
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value.replace(/\\n/g, "\n").trim();
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function createGithubAppJwt(nowSeconds = Math.floor(Date.now() / 1000)): string {
  const appId = githubAppId();
  const pem = normalizeGithubAppPrivateKey(githubAppPrivateKey());
  if (!appId || !pem) {
    throw new GithubAppError("GitHub App is not configured", 503);
  }

  const header = base64UrlJson({ alg: "RS256", typ: "JWT" });
  const payload = base64UrlJson({
    iat: nowSeconds - 60,
    exp: nowSeconds + 540,
    iss: appId,
  });
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(pem);
  return `${signingInput}.${base64Url(signature)}`;
}

function secretsMatch(left: string, right: string): boolean {
  const leftHash = createHmac("sha256", "busyboy-github-state").update(left).digest();
  const rightHash = createHmac("sha256", "busyboy-github-state").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function signStatePayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createGithubInstallState(userId: string, now = Date.now()): string {
  const secret = githubInstallStateSecret();
  if (!secret) {
    throw new GithubAppError("GitHub install state secret is not configured", 503);
  }
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = now + STATE_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ userId, nonce, expiresAt }),
    "utf8",
  ).toString("base64url");
  const signature = signStatePayload(payload, secret);
  return `${payload}.${signature}`;
}

export function verifyGithubInstallState(input: {
  state: string;
  cookieState: string;
  userId: string;
  now?: number;
}): boolean {
  const secret = githubInstallStateSecret();
  if (!secret) return false;
  if (!input.state || !input.cookieState) return false;
  if (!secretsMatch(input.state, input.cookieState)) return false;

  const separator = input.state.lastIndexOf(".");
  if (separator <= 0) return false;
  const payload = input.state.slice(0, separator);
  const signature = input.state.slice(separator + 1);
  if (!payload || !signature) return false;
  const expected = signStatePayload(payload, secret);
  if (!secretsMatch(signature, expected)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: string;
      nonce?: string;
      expiresAt?: number;
    };
    if (decoded.userId !== input.userId) return false;
    if (!decoded.nonce) return false;
    if (!Number.isFinite(decoded.expiresAt) || (decoded.expiresAt ?? 0) < (input.now ?? Date.now())) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function githubInstallStateCookie(state: string, maxAgeSeconds = 600): string {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return [
    `${GITHUB_INSTALL_STATE_COOKIE}=${encodeURIComponent(state)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearGithubInstallStateCookie(): string {
  return githubInstallStateCookie("", 0);
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${name}=`)) continue;
    return decodeURIComponent(trimmed.slice(name.length + 1));
  }
  return "";
}

export function githubAppInstallUrl(state: string): string {
  const slug = githubAppSlug();
  if (!slug) {
    throw new GithubAppError("GitHub App is not configured", 503);
  }
  const url = new URL(`https://github.com/apps/${encodeURIComponent(slug)}/installations/new`);
  url.searchParams.set("state", state);
  return url.toString();
}

export function githubAppCallbackUrl(request: Request): string {
  return new URL("/api/github/callback", request.url).toString();
}

export async function exchangeGithubUserCode(input: {
  code: string;
  redirectUri: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const clientId = githubAppClientId();
  const clientSecret = githubAppClientSecret();
  const code = input.code.trim();
  if (!clientId || !clientSecret) {
    throw new GithubAppError("GitHub App is not configured", 503);
  }
  if (!code) {
    throw new GithubAppError("GitHub OAuth code is required", 400);
  }

  const fetchFn = input.fetchFn ?? githubAppFetch();
  const response = await fetchFn("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "busyboy-alpha",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: input.redirectUri,
    }),
  });
  const body = (await response.json().catch(() => null)) as
    | { access_token?: string; error?: string }
    | null;
  const token = body?.access_token?.trim() ?? "";
  if (!response.ok || !token) {
    throw new GithubAppError("GitHub user authorization failed", 403);
  }
  return token;
}

export async function listUserInstallations(
  userAccessToken: string,
  fetchFn: FetchFn = githubAppFetch(),
): Promise<string[]> {
  const token = userAccessToken.trim();
  if (!token) {
    throw new GithubAppError("GitHub user authorization failed", 403);
  }

  const installationIds: string[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const { status, body } = await githubJson<{
      installations?: Array<{ id?: number | string }>;
    }>(
      `${GITHUB_API}/user/installations?per_page=100&page=${page}`,
      {
        headers: {
          ...GITHUB_HEADERS,
          Authorization: `Bearer ${token}`,
        },
      },
      fetchFn,
    );
    if (status !== 200) {
      throw new GithubAppError("GitHub user installations could not be listed", 403);
    }
    const batch = body?.installations ?? [];
    for (const entry of batch) {
      const id = String(entry.id ?? "").trim();
      if (/^[0-9]{1,20}$/.test(id)) installationIds.push(id);
    }
    if (batch.length < 100) break;
  }
  return installationIds;
}

export async function assertCallerOwnsInstallation(input: {
  installationId: string;
  userAccessToken: string;
  fetchFn?: FetchFn;
}): Promise<void> {
  const installationId = assertInstallationId(input.installationId);
  const owned = await listUserInstallations(
    input.userAccessToken,
    input.fetchFn ?? githubAppFetch(),
  );
  if (!owned.includes(installationId)) {
    throw new GithubAppError("GitHub installation is not accessible to this user", 403);
  }
}

export function normalizeAllowedRepoFullName(value: string): string | null {
  try {
    const parsed = parseGithubRepoFullName(value);
    return githubRepoFullName(parsed).toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeAllowedRepos(values: unknown): string[] {
  const raw = Array.isArray(values) ? values : [];
  const seen = new Set<string>();
  const allowed: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const fullName = normalizeAllowedRepoFullName(value);
    if (!fullName || seen.has(fullName)) continue;
    seen.add(fullName);
    allowed.push(fullName);
  }
  return allowed;
}

export function installationAllowsRepo(allowedRepos: unknown, fullName: string): boolean {
  const allowed = new Set(normalizeAllowedRepos(allowedRepos));
  if (allowed.size === 0) return false;
  const normalized = normalizeAllowedRepoFullName(fullName);
  return Boolean(normalized && allowed.has(normalized));
}

export function repoHasPushPermission(permissions: unknown): boolean {
  if (!permissions || typeof permissions !== "object") return false;
  return (permissions as { push?: unknown }).push === true;
}

export type UserInstallationRepoAccess = {
  allowedRepos: string[];
  writableRepos: string[];
};

export async function fetchGithubAuthenticatedUser(
  userAccessToken: string,
  fetchFn: FetchFn = githubAppFetch(),
): Promise<{ id: number; login: string }> {
  const token = userAccessToken.trim();
  if (!token) {
    throw new GithubAppError("GitHub user authorization failed", 403);
  }
  const { status, body } = await githubJson<{
    id?: number | string;
    login?: string;
  }>(
    `${GITHUB_API}/user`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${token}`,
      },
    },
    fetchFn,
  );
  const id = Number(body?.id);
  const login = body?.login?.trim() ?? "";
  if (status !== 200 || !Number.isSafeInteger(id) || id <= 0 || !login) {
    throw new GithubAppError("GitHub user identity could not be verified", 403);
  }
  return { id, login };
}

export async function listUserInstallationRepos(
  userAccessToken: string,
  installationId: string,
  fetchFn: FetchFn = githubAppFetch(),
): Promise<UserInstallationRepoAccess> {
  const token = userAccessToken.trim();
  if (!token) {
    throw new GithubAppError("GitHub user authorization failed", 403);
  }
  const id = assertInstallationId(installationId);
  const allowed: string[] = [];
  const writable: string[] = [];
  const seenAllowed = new Set<string>();
  const seenWritable = new Set<string>();

  for (let page = 1; page <= 10; page += 1) {
    const { status, body } = await githubJson<{
      repositories?: Array<{
        full_name?: string;
        permissions?: { pull?: boolean; push?: boolean; admin?: boolean };
      }>;
    }>(
      `${GITHUB_API}/user/installations/${id}/repositories?per_page=100&page=${page}`,
      {
        headers: {
          ...GITHUB_HEADERS,
          Authorization: `Bearer ${token}`,
        },
      },
      fetchFn,
    );
    if (status !== 200) {
      throw new GithubAppError("GitHub user repositories could not be listed", 403);
    }
    const batch = body?.repositories ?? [];
    for (const entry of batch) {
      const fullName = normalizeAllowedRepoFullName(entry.full_name?.trim() ?? "");
      if (!fullName) continue;
      if (!seenAllowed.has(fullName)) {
        seenAllowed.add(fullName);
        allowed.push(fullName);
      }
      if (repoHasPushPermission(entry.permissions) && !seenWritable.has(fullName)) {
        seenWritable.add(fullName);
        writable.push(fullName);
      }
    }
    if (batch.length < 100) break;
  }
  return { allowedRepos: allowed, writableRepos: writable };
}

async function githubJson<T>(
  url: string,
  init: RequestInit,
  fetchFn: FetchFn,
): Promise<{ status: number; body: T | null }> {
  const response = await fetchFn(url, init);
  const body = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, body };
}

function assertInstallationId(installationId: string): string {
  const value = installationId.trim();
  if (!/^[0-9]{1,20}$/.test(value)) {
    throw new GithubAppError("Invalid GitHub installation id", 400);
  }
  return value;
}

function assertAccountType(value: string): GithubAccountType {
  if (value === "User" || value === "Organization") return value;
  throw new GithubAppError("GitHub installation account type is not allowed", 400);
}

export async function fetchGithubInstallation(
  installationId: string,
  fetchFn: FetchFn = githubAppFetch(),
): Promise<GithubInstallationRecord> {
  const id = assertInstallationId(installationId);
  const jwt = createGithubAppJwt();
  const { status, body } = await githubJson<{
    id?: number | string;
    account?: { login?: string; type?: string } | null;
  }>(
    `${GITHUB_API}/app/installations/${id}`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${jwt}`,
      },
    },
    fetchFn,
  );
  const login = body?.account?.login?.trim() ?? "";
  const type = body?.account?.type?.trim() ?? "";
  if (status !== 200 || !login) {
    throw new GithubAppError("GitHub installation could not be verified", 400);
  }
  return {
    installationId: id,
    accountLogin: login,
    accountType: assertAccountType(type),
  };
}

async function mintInstallationAccessToken(input: {
  installationId: string;
  repositories?: string[];
  permissions: Record<string, string>;
  fetchFn: FetchFn;
}): Promise<string> {
  const id = assertInstallationId(input.installationId);
  const jwt = createGithubAppJwt();
  const payload: Record<string, unknown> = {
    permissions: input.permissions,
  };
  if (input.repositories) {
    payload.repositories = input.repositories;
  }
  const { status, body } = await githubJson<{ token?: string }>(
    `${GITHUB_API}/app/installations/${id}/access_tokens`,
    {
      method: "POST",
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${jwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    input.fetchFn,
  );
  const token = body?.token?.trim() ?? "";
  if ((status !== 201 && status !== 200) || !token) {
    throw new GithubAppError("GitHub installation token could not be minted", 502);
  }
  return token;
}

export const GITHUB_READ_PERMISSIONS = {
  metadata: "read",
  contents: "read",
  pull_requests: "read",
  checks: "read",
  actions: "read",
  issues: "read",
} as const;

export async function mintRepoInstallationToken(input: {
  installationId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  return mintInstallationAccessToken({
    installationId: input.installationId,
    repositories: [parsed.repo],
    permissions: { contents: "write", pull_requests: "write" },
    fetchFn: input.fetchFn ?? githubAppFetch(),
  });
}

export async function mintRepoReadInstallationToken(input: {
  installationId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  return mintInstallationAccessToken({
    installationId: input.installationId,
    repositories: [parsed.repo],
    permissions: { ...GITHUB_READ_PERMISSIONS },
    fetchFn: input.fetchFn ?? githubAppFetch(),
  });
}

export async function resolveGithubReadToken(input: {
  userId?: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string | null> {
  try {
    return await resolveSandboxGithubReadToken({
      userId: input.userId,
      owner: input.owner,
      repo: input.repo,
      fetchFn: input.fetchFn,
    });
  } catch {
    return null;
  }
}

function githubUserIdsMatch(left: unknown, right: unknown): boolean {
  const leftId = Number(left);
  const rightId = Number(right);
  return (
    Number.isSafeInteger(leftId) &&
    Number.isSafeInteger(rightId) &&
    leftId > 0 &&
    leftId === rightId
  );
}

async function pruneRevokedRepoGrant(input: {
  userId: string;
  installationId: string;
  fullName: string;
  removeAllowed: boolean;
}): Promise<void> {
  const db = createScopedDb(input.userId);
  await db.pruneGithubInstallationRepo({
    installationId: input.installationId,
    fullName: input.fullName,
    removeAllowed: input.removeAllowed,
  });
}

async function assertLiveRepoWriteAccess(input: {
  userId: string;
  installation: {
    installationId: string;
    githubUserId: number | null;
    githubUserLogin: string | null;
  };
  owner: string;
  repo: string;
  fullName: string;
  fetchFn: FetchFn;
}): Promise<void> {
  const githubUserId = input.installation.githubUserId;
  const githubUserLogin = input.installation.githubUserLogin?.trim() ?? "";
  if (!githubUserId || !githubUserLogin) {
    throw new GithubAppError("GitHub installation must be re-linked", 403);
  }

  const readToken = await mintInstallationAccessToken({
    installationId: input.installation.installationId,
    repositories: [input.repo],
    permissions: { metadata: "read", contents: "read" },
    fetchFn: input.fetchFn,
  });
  const { status, body } = await githubJson<{
    permission?: string;
    user?: { id?: number | string } | null;
  }>(
    `${GITHUB_API}/repos/${input.owner}/${input.repo}/collaborators/${encodeURIComponent(githubUserLogin)}/permission`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${readToken}`,
      },
    },
    input.fetchFn,
  );
  const permission = body?.permission?.trim() ?? "";
  const idMatches = githubUserIdsMatch(body?.user?.id, githubUserId);
  const canWrite = permission === "admin" || permission === "write";
  if (status !== 200 || !idMatches || !canWrite) {
    await pruneRevokedRepoGrant({
      userId: input.userId,
      installationId: input.installation.installationId,
      fullName: input.fullName,
      removeAllowed: status === 404 || permission === "none",
    });
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
}

async function assertLiveRepoReadAccess(input: {
  userId: string;
  installation: {
    installationId: string;
    githubUserId: number | null;
    githubUserLogin: string | null;
  };
  owner: string;
  repo: string;
  fullName: string;
  fetchFn: FetchFn;
}): Promise<void> {
  const githubUserId = input.installation.githubUserId;
  const githubUserLogin = input.installation.githubUserLogin?.trim() ?? "";
  if (!githubUserId || !githubUserLogin) {
    throw new GithubAppError("GitHub installation must be re-linked", 403);
  }

  const readToken = await mintInstallationAccessToken({
    installationId: input.installation.installationId,
    repositories: [input.repo],
    permissions: { metadata: "read", contents: "read" },
    fetchFn: input.fetchFn,
  });
  const { status, body } = await githubJson<{
    permission?: string;
    user?: { id?: number | string } | null;
  }>(
    `${GITHUB_API}/repos/${input.owner}/${input.repo}/collaborators/${encodeURIComponent(githubUserLogin)}/permission`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${readToken}`,
      },
    },
    input.fetchFn,
  );
  const permission = body?.permission?.trim() ?? "";
  const idMatches = githubUserIdsMatch(body?.user?.id, githubUserId);
  const canRead =
    permission === "admin" ||
    permission === "maintain" ||
    permission === "write" ||
    permission === "triage" ||
    permission === "read";
  if (status !== 200 || !idMatches || !canRead) {
    await pruneRevokedRepoGrant({
      userId: input.userId,
      installationId: input.installation.installationId,
      fullName: input.fullName,
      removeAllowed: status === 404 || permission === "none",
    });
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
}

export async function resolveRepoAccessForUser(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<{
  installationId: string;
  owner: string;
  repo: string;
  fullName: string;
}> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fullName = githubRepoFullName(parsed);
  const normalized = normalizeAllowedRepoFullName(fullName) ?? fullName.toLowerCase();
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const db = createScopedDb(input.userId);
  const installations = await db.listGithubInstallations();
  for (const installation of installations) {
    if (!installationAllowsRepo(installation.writableRepos, fullName)) continue;
    await assertLiveRepoWriteAccess({
      userId: input.userId,
      installation,
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: normalized,
      fetchFn,
    });
    return {
      installationId: installation.installationId,
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: normalized,
    };
  }
  throw new GithubAppError("GitHub repository is not authorized for this user", 403);
}

export async function mintInstallationTokenForRepo(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const access = await resolveRepoAccessForUser(input);
  return mintRepoInstallationToken({
    installationId: access.installationId,
    owner: access.owner,
    repo: access.repo,
    fetchFn: input.fetchFn,
  });
}

const READ_PERMISSIONS = new Set(["admin", "maintain", "write", "triage", "read"]);

export async function resolveRepoReadAccessForUser(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<{
  installationId: string;
  owner: string;
  repo: string;
  fullName: string;
  token: string;
}> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fullName = githubRepoFullName(parsed);
  const normalized = normalizeAllowedRepoFullName(fullName) ?? fullName.toLowerCase();
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const db = createScopedDb(input.userId);
  const installations = await db.listGithubInstallations();
  for (const installation of installations) {
    if (!installationAllowsRepo(installation.allowedRepos, fullName)) continue;
    await assertLiveRepoReadAccess({
      userId: input.userId,
      installation,
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: normalized,
      fetchFn,
    });
    const token = await mintInstallationAccessToken({
      installationId: installation.installationId,
      repositories: [parsed.repo],
      permissions: { metadata: "read", contents: "read" },
      fetchFn,
    });
    return {
      installationId: installation.installationId,
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: normalized,
      token,
    };
  }
  throw new GithubAppError("GitHub repository is not authorized for this user", 403);
}

export async function mintReadTokenForRepo(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const access = await resolveRepoReadAccessForUser(input);
  return access.token;
}

export async function resolveAgentGithubSearchToken(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const db = createScopedDb(input.userId);
  const installations = await db.listGithubInstallations();
  if (installations.length === 0 || !isGitHubAppConfigured()) {
    throw new GithubAppError(
      "GitHub code search requires a repository-scoped installation token",
      403,
    );
  }
  return mintReadTokenForRepo({
    userId: input.userId,
    owner: parsed.owner,
    repo: parsed.repo,
    fetchFn,
  });
}

export async function resolveAgentGithubReadToken(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fullName = githubRepoFullName(parsed);
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const { isGithubMockEnabled } = await import("./github-mock");
  if (isGithubMockEnabled()) {
    return "ghs_mock_token";
  }
  const db = createScopedDb(input.userId);
  const installations = await db.listGithubInstallations();
  if (installations.length > 0 && isGitHubAppConfigured()) {
    return mintReadTokenForRepo({
      userId: input.userId,
      owner: parsed.owner,
      repo: parsed.repo,
      fetchFn,
    });
  }

  const defaultRepo = githubRepoFullName(parseGithubHttpsRepo(getDefaultRepoUrl()));
  const pat = getGithubToken();
  if (!pat || fullName !== defaultRepo) {
    throw new GithubAppError("GitHub read access is not available for this repository", 403);
  }
  const identity = await linkedGithubIdentity(input.userId);
  if (!identity) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
  const { status, body } = await githubJson<{
    permission?: string;
    user?: { id?: number | string } | null;
  }>(
    `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/collaborators/${encodeURIComponent(identity.githubUserLogin)}/permission`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${pat}`,
      },
    },
    fetchFn,
  );
  const permission = body?.permission?.trim() ?? "";
  if (
    status !== 200 ||
    !githubUserIdsMatch(body?.user?.id, identity.githubUserId) ||
    !READ_PERMISSIONS.has(permission)
  ) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
  return pat;
}

export async function listInstallationRepos(
  installationId: string,
  fetchFn: FetchFn = githubAppFetch(),
): Promise<GithubRepoSummary[]> {
  const id = assertInstallationId(installationId);
  const token = await mintInstallationAccessToken({
    installationId: id,
    permissions: { metadata: "read" },
    fetchFn,
  });

  const repos: GithubRepoSummary[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const { status, body } = await githubJson<{
      repositories?: Array<{
        full_name?: string;
        private?: boolean;
        name?: string;
        owner?: { login?: string };
      }>;
    }>(
      `${GITHUB_API}/installation/repositories?per_page=100&page=${page}`,
      {
        headers: {
          ...GITHUB_HEADERS,
          Authorization: `Bearer ${token}`,
        },
      },
      fetchFn,
    );
    if (status !== 200) {
      throw new GithubAppError("GitHub installation repositories could not be listed", 502);
    }
    const batch = body?.repositories ?? [];
    for (const entry of batch) {
      const fullName = entry.full_name?.trim() ?? "";
      try {
        const parsed = parseGithubRepoFullName(fullName);
        repos.push({
          fullName: githubRepoFullName(parsed),
          owner: parsed.owner,
          repo: parsed.repo,
          private: Boolean(entry.private),
          installationId: id,
          canPush: false,
        });
      } catch {
        // Skip names that fail the owner/repo allowlist.
      }
    }
    if (batch.length < 100) break;
  }
  return repos;
}

export function defaultRepoSummary(): GithubRepoSummary {
  const parsed = parseGithubHttpsRepo(getDefaultRepoUrl());
  return {
    fullName: githubRepoFullName(parsed),
    owner: parsed.owner,
    repo: parsed.repo,
    private: false,
    installationId: null,
    canPush: false,
  };
}

function repoSummaryFromAllowedName(
  fullName: string,
  installationId: string,
  canPush: boolean,
): GithubRepoSummary | null {
  try {
    const parsed = parseGithubRepoFullName(fullName);
    return {
      fullName: githubRepoFullName(parsed),
      owner: parsed.owner,
      repo: parsed.repo,
      private: false,
      installationId,
      canPush,
    };
  } catch {
    return null;
  }
}

export async function listAccessibleGithubRepos(
  userId: string,
): Promise<GithubRepoSummary[]> {
  const db = createScopedDb(userId);
  const installations = await db.listGithubInstallations();
  if (installations.length === 0) {
    if (!getGithubToken()) return [];
    const { userMayUseOwnerDefaultRepo } = await import("./task-github");
    return (await userMayUseOwnerDefaultRepo(userId)) ? [defaultRepoSummary()] : [];
  }

  const seen = new Set<string>();
  const repos: GithubRepoSummary[] = [];
  for (const installation of installations) {
    const writable = new Set(normalizeAllowedRepos(installation.writableRepos));
    for (const fullName of normalizeAllowedRepos(installation.allowedRepos)) {
      if (seen.has(fullName)) continue;
      const summary = repoSummaryFromAllowedName(
        fullName,
        installation.installationId,
        writable.has(fullName),
      );
      if (!summary) continue;
      seen.add(fullName);
      repos.push(summary);
    }
  }
  return repos;
}

export async function mintReadInstallationTokenForRepo(input: {
  userId: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const access = await resolveRepoReadAccessForUser({
    userId: input.userId,
    owner: input.owner,
    repo: input.repo,
    fetchFn: input.fetchFn,
  });
  return mintRepoReadInstallationToken({
    installationId: access.installationId,
    owner: access.owner,
    repo: access.repo,
    fetchFn: input.fetchFn,
  });
}

export async function resolveSandboxGithubReadToken(input: {
  userId?: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string | null> {
  const { isGithubMockEnabled } = await import("./github-mock");
  const { isTestGithubDisconnected, noteGithubCall } = await import("./task-github");
  noteGithubCall(input.userId);
  if (isTestGithubDisconnected(input.userId)) {
    return null;
  }
  if (isGithubMockEnabled()) {
    return "ghs_mock_token";
  }
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fullName = githubRepoFullName(parsed);
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const defaultRepo = githubRepoFullName(parseGithubHttpsRepo(getDefaultRepoUrl()));

  try {
    if (input.userId && isGitHubAppConfigured()) {
      const db = createScopedDb(input.userId);
      const installations = await db.listGithubInstallations();
      if (installations.length > 0) {
        return await mintReadInstallationTokenForRepo({
          userId: input.userId,
          owner: parsed.owner,
          repo: parsed.repo,
          fetchFn,
        });
      }
    }

    if (fullName !== defaultRepo) return null;
    return await resolveDefaultRepoPatToken({
      userId: input.userId,
      owner: parsed.owner,
      repo: parsed.repo,
      fetchFn,
    });
  } catch (error) {
    if (error instanceof GithubAppError) {
      throw new GithubAppError(
        error.message.startsWith("GitHub read access for ")
          ? error.message
          : `GitHub read access for ${fullName} is not available: ${error.message}`,
        error.status,
      );
    }
    throw error;
  }
}

export async function resolveSandboxGithubToken(input: {
  userId?: string;
  owner: string;
  repo: string;
  fetchFn?: FetchFn;
}): Promise<string | null> {
  const { isGithubMockEnabled } = await import("./github-mock");
  const { isTestGithubDisconnected, noteGithubCall } = await import("./task-github");
  noteGithubCall(input.userId);
  if (isTestGithubDisconnected(input.userId)) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
  if (isGithubMockEnabled()) {
    return "ghs_mock_token";
  }
  const parsed = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fullName = githubRepoFullName(parsed);
  const fetchFn = input.fetchFn ?? githubAppFetch();
  const defaultRepo = githubRepoFullName(parseGithubHttpsRepo(getDefaultRepoUrl()));

  try {
    if (input.userId && isGitHubAppConfigured()) {
      const db = createScopedDb(input.userId);
      const installations = await db.listGithubInstallations();
      if (installations.length > 0) {
        return await mintInstallationTokenForRepo({
          userId: input.userId,
          owner: parsed.owner,
          repo: parsed.repo,
          fetchFn,
        });
      }
    }

    if (fullName !== defaultRepo) return null;
    return await resolveDefaultRepoPatToken({
      userId: input.userId,
      owner: parsed.owner,
      repo: parsed.repo,
      fetchFn,
    });
  } catch (error) {
    if (error instanceof GithubAppError) {
      throw new GithubAppError(
        error.message.startsWith("GitHub write access for ")
          ? error.message
          : `GitHub write access for ${fullName} is not available: ${error.message}`,
        error.status,
      );
    }
    throw error;
  }
}

async function linkedGithubIdentity(userId: string): Promise<{
  githubUserId: number;
  githubUserLogin: string;
} | null> {
  const db = createScopedDb(userId);
  const installations = await db.listGithubInstallations();
  for (const installation of installations) {
    const githubUserId = installation.githubUserId;
    const githubUserLogin = installation.githubUserLogin?.trim() ?? "";
    if (githubUserId && githubUserLogin) {
      return { githubUserId, githubUserLogin };
    }
  }
  return null;
}

async function assertLiveRepoWriteAccessWithToken(input: {
  token: string;
  githubUserId: number;
  githubUserLogin: string;
  owner: string;
  repo: string;
  fetchFn: FetchFn;
}): Promise<void> {
  const { status, body } = await githubJson<{
    permission?: string;
    user?: { id?: number | string } | null;
  }>(
    `${GITHUB_API}/repos/${input.owner}/${input.repo}/collaborators/${encodeURIComponent(input.githubUserLogin)}/permission`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Bearer ${input.token}`,
      },
    },
    input.fetchFn,
  );
  const permission = body?.permission?.trim() ?? "";
  const idMatches = githubUserIdsMatch(body?.user?.id, input.githubUserId);
  const canWrite = permission === "admin" || permission === "write";
  if (status !== 200 || !idMatches || !canWrite) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }
}

async function resolveDefaultRepoPatToken(input: {
  userId?: string;
  owner: string;
  repo: string;
  fetchFn: FetchFn;
}): Promise<string | null> {
  const pat = getGithubToken();
  if (!pat) return null;
  if (!input.userId) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }

  const identity = await linkedGithubIdentity(input.userId);
  if (!identity) {
    throw new GithubAppError("GitHub repository is not authorized for this user", 403);
  }

  await assertLiveRepoWriteAccessWithToken({
    token: pat,
    githubUserId: identity.githubUserId,
    githubUserLogin: identity.githubUserLogin,
    owner: input.owner,
    repo: input.repo,
    fetchFn: input.fetchFn,
  });
  return pat;
}

export function publicInstallationView(row: {
  installationId: string;
  accountLogin: string;
  accountType: string;
  allowedRepos?: string[] | null;
  writableRepos?: string[] | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const allowedRepos = Array.isArray(row.allowedRepos) ? row.allowedRepos : [];
  const writableRepos = Array.isArray(row.writableRepos) ? row.writableRepos : [];
  return {
    installationId: row.installationId,
    accountLogin: row.accountLogin,
    accountType: row.accountType,
    allowedRepoCount: allowedRepos.length,
    writableRepoCount: writableRepos.length,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
