import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "../settings-crypto";
import { getDb } from "../db/client";
import { connectorOauthClients } from "../db/schema";
import { createScopedDb } from "../db/scoped";
import { slackClientId, slackClientSecret } from "../env";
import { newId } from "../ids";
import { assertConnectorOauthUrl, connectorFetch } from "./allowlist";
import { getConnector } from "./registry";
import type { ConnectorId, ConnectorTokenSet, OauthServerMetadata } from "./types";

export const CONNECTOR_OAUTH_STATE_COOKIE = "busyboy_connector_oauth_state";
const STATE_TTL_MS = 10 * 60 * 1000;

export class ConnectorOauthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ConnectorOauthError";
    this.status = status;
  }
}

function stateSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (!secret) {
    throw new ConnectorOauthError("OAuth state secret is not configured", 503);
  }
  return secret;
}

function secretsMatch(left: string, right: string): boolean {
  const leftHash = createHmac("sha256", "busyboy-connector-state").update(left).digest();
  const rightHash = createHmac("sha256", "busyboy-connector-state").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function signStatePayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function createConnectorOauthState(input: {
  userId: string;
  connectorId: ConnectorId;
  now?: number;
}): string {
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = (input.now ?? Date.now()) + STATE_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      userId: input.userId,
      connectorId: input.connectorId,
      nonce,
      expiresAt,
    }),
    "utf8",
  ).toString("base64url");
  return `${payload}.${signStatePayload(payload, stateSecret())}`;
}

export function verifyConnectorOauthState(input: {
  state: string;
  cookieState: string;
  userId: string;
  connectorId: ConnectorId;
  now?: number;
}): boolean {
  if (!input.state || !input.cookieState) return false;
  if (!secretsMatch(input.state, input.cookieState)) return false;
  const separator = input.state.lastIndexOf(".");
  if (separator <= 0) return false;
  const payload = input.state.slice(0, separator);
  const signature = input.state.slice(separator + 1);
  if (!payload || !signature) return false;
  if (!secretsMatch(signature, signStatePayload(payload, stateSecret()))) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: string;
      connectorId?: string;
      nonce?: string;
      expiresAt?: number;
    };
    if (decoded.userId !== input.userId) return false;
    if (decoded.connectorId !== input.connectorId) return false;
    if (!decoded.nonce) return false;
    if (!Number.isFinite(decoded.expiresAt) || (decoded.expiresAt ?? 0) < (input.now ?? Date.now())) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function connectorOauthStateCookie(state: string, maxAgeSeconds = 600): string {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return [
    `${CONNECTOR_OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearConnectorOauthStateCookie(): string {
  return connectorOauthStateCookie("", 0);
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

export function connectorCallbackUrl(origin: string, connectorId: ConnectorId): string {
  return `${origin.replace(/\/$/, "")}/api/connectors/${connectorId}/callback`;
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  return (await response.json().catch(() => null)) as Record<string, unknown> | null;
}

export async function discoverOauthMetadata(
  connectorId: ConnectorId,
  fetchFn: typeof fetch = fetch,
): Promise<OauthServerMetadata> {
  const connector = getConnector(connectorId);
  const metadataUrl =
    connectorId === "notion"
      ? "https://mcp.notion.com/.well-known/oauth-authorization-server"
      : "https://mcp.slack.com/.well-known/oauth-authorization-server";
  const response = await connectorFetch(metadataUrl, { headers: { Accept: "application/json" } }, fetchFn);
  const body = await readJson(response);
  const issuer = typeof body?.issuer === "string" ? body.issuer : "";
  const authorizationEndpoint =
    typeof body?.authorization_endpoint === "string" ? body.authorization_endpoint : "";
  const tokenEndpoint = typeof body?.token_endpoint === "string" ? body.token_endpoint : "";
  const registrationEndpoint =
    typeof body?.registration_endpoint === "string" ? body.registration_endpoint : null;
  const methods = Array.isArray(body?.code_challenge_methods_supported)
    ? body.code_challenge_methods_supported.filter((value): value is string => typeof value === "string")
    : [];
  if (!response.ok || !issuer || !authorizationEndpoint || !tokenEndpoint) {
    throw new ConnectorOauthError(`${connector.name} OAuth metadata could not be loaded`, 502);
  }
  if (!methods.includes("S256")) {
    throw new ConnectorOauthError(`${connector.name} OAuth does not support PKCE S256`, 502);
  }
  try {
    assertConnectorOauthUrl(connectorId, "issuer", issuer);
    assertConnectorOauthUrl(connectorId, "authorization", authorizationEndpoint);
    assertConnectorOauthUrl(connectorId, "token", tokenEndpoint);
    if (registrationEndpoint) {
      assertConnectorOauthUrl(connectorId, "registration", registrationEndpoint);
    }
  } catch {
    throw new ConnectorOauthError(`${connector.name} OAuth metadata could not be loaded`, 502);
  }
  return {
    issuer,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    codeChallengeMethods: methods,
  };
}

async function getStoredClient(connectorId: ConnectorId, redirectUri: string) {
  const db = await getDb();
  const rows = await db
    .select()
    .from(connectorOauthClients)
    .where(
      and(
        eq(connectorOauthClients.connectorId, connectorId),
        eq(connectorOauthClients.redirectUri, redirectUri),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function storeClient(input: {
  connectorId: ConnectorId;
  redirectUri: string;
  clientId: string;
  clientSecret?: string | null;
}) {
  const db = await getDb();
  const existing = await getStoredClient(input.connectorId, input.redirectUri);
  if (existing) return existing;
  const row = {
    id: newId(),
    connectorId: input.connectorId,
    redirectUri: input.redirectUri,
    clientId: input.clientId,
    clientSecretEnc: input.clientSecret ? encryptSecret(input.clientSecret) : null,
    createdAt: new Date(),
  };
  await db.insert(connectorOauthClients).values(row);
  return row;
}

export async function resolveOauthClient(input: {
  connectorId: ConnectorId;
  redirectUri: string;
  metadata: OauthServerMetadata;
  fetchFn?: typeof fetch;
}): Promise<{ clientId: string; clientSecret: string | null }> {
  const connector = getConnector(input.connectorId);
  if (connector.authKind === "confidential-app") {
    const clientId = slackClientId();
    const clientSecret = slackClientSecret();
    if (!clientId || !clientSecret) {
      throw new ConnectorOauthError("Slack is not configured", 503);
    }
    return { clientId, clientSecret };
  }

  const stored = await getStoredClient(input.connectorId, input.redirectUri);
  if (stored) {
    return {
      clientId: stored.clientId,
      clientSecret: stored.clientSecretEnc ? decryptSecret(stored.clientSecretEnc) : null,
    };
  }

  if (!input.metadata.registrationEndpoint) {
    throw new ConnectorOauthError(`${connector.name} does not support dynamic client registration`, 502);
  }

  const response = await connectorFetch(
    input.metadata.registrationEndpoint,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_name: "BusyBoy",
        redirect_uris: [input.redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    },
    input.fetchFn ?? fetch,
  );
  const body = await readJson(response);
  const clientId = typeof body?.client_id === "string" ? body.client_id.trim() : "";
  if (!response.ok || !clientId) {
    throw new ConnectorOauthError(`${connector.name} client registration failed`, 502);
  }
  const clientSecret =
    typeof body?.client_secret === "string" && body.client_secret.trim()
      ? body.client_secret.trim()
      : null;
  await storeClient({
    connectorId: input.connectorId,
    redirectUri: input.redirectUri,
    clientId,
    clientSecret,
  });
  return { clientId, clientSecret };
}

export function buildAuthorizationUrl(input: {
  metadata: OauthServerMetadata;
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
  connectorId: ConnectorId;
}): string {
  const connector = getConnector(input.connectorId);
  const url = assertConnectorOauthUrl(
    input.connectorId,
    "authorization",
    input.metadata.authorizationEndpoint,
  );
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("resource", connector.resource);
  if (connector.scopes.length > 0) {
    const separator = input.connectorId === "slack" ? "," : " ";
    url.searchParams.set("scope", connector.scopes.join(separator));
  }
  return url.toString();
}

function parseTokenBody(
  connectorId: ConnectorId,
  body: Record<string, unknown> | null,
): ConnectorTokenSet {
  if (!body) {
    throw new ConnectorOauthError("OAuth token response was empty", 502);
  }
  if (connectorId === "slack" && body.ok === false) {
    throw new ConnectorOauthError("Slack authorization failed", 403);
  }
  const authedUser =
    body.authed_user && typeof body.authed_user === "object"
      ? (body.authed_user as Record<string, unknown>)
      : null;
  const accessToken = String(
    (typeof body.access_token === "string" && body.access_token) ||
      (typeof authedUser?.access_token === "string" && authedUser.access_token) ||
      "",
  ).trim();
  if (!accessToken) {
    throw new ConnectorOauthError("OAuth token response did not include an access token", 502);
  }
  const refreshToken = String(
    (typeof body.refresh_token === "string" && body.refresh_token) ||
      (typeof authedUser?.refresh_token === "string" && authedUser.refresh_token) ||
      "",
  ).trim();
  const expiresIn = Number(body.expires_in ?? authedUser?.expires_in);
  const team =
    body.team && typeof body.team === "object" ? (body.team as Record<string, unknown>) : null;
  const workspaceName =
    typeof body.workspace_name === "string" ? body.workspace_name.trim() : "";
  const teamName = typeof team?.name === "string" ? team.name.trim() : "";
  const accountName =
    workspaceName ||
    teamName ||
    (typeof body.email_domain === "string" && body.email_domain.trim()) ||
    getConnector(connectorId).name;
  const accountId = String(
    (typeof team?.id === "string" && team.id) ||
      (typeof body.workspace_id === "string" && body.workspace_id) ||
      (typeof body.user_id === "string" && body.user_id) ||
      (typeof authedUser?.id === "string" && authedUser.id) ||
      "",
  ).trim();
  return {
    accessToken,
    refreshToken: refreshToken || null,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null,
    scopes: typeof body.scope === "string" ? body.scope : null,
    accountName,
    accountId: accountId || null,
  };
}

async function postToken(
  tokenEndpoint: string,
  params: URLSearchParams,
  fetchFn: typeof fetch,
): Promise<Record<string, unknown> | null> {
  const response = await connectorFetch(
    tokenEndpoint,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    },
    fetchFn,
  );
  const body = await readJson(response);
  if (!response.ok) {
    const error = typeof body?.error === "string" ? body.error : "";
    if (error === "invalid_grant") {
      throw new ConnectorOauthError("REAUTH_REQUIRED", 401);
    }
    throw new ConnectorOauthError("OAuth token request failed", 502);
  }
  return body;
}

export async function exchangeAuthorizationCode(input: {
  connectorId: ConnectorId;
  metadata: OauthServerMetadata;
  clientId: string;
  clientSecret: string | null;
  code: string;
  redirectUri: string;
  verifier: string;
  fetchFn?: typeof fetch;
}): Promise<ConnectorTokenSet> {
  const connector = getConnector(input.connectorId);
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    code_verifier: input.verifier,
    resource: connector.resource,
  });
  if (input.clientSecret) params.set("client_secret", input.clientSecret);
  const body = await postToken(input.metadata.tokenEndpoint, params, input.fetchFn ?? fetch);
  return parseTokenBody(input.connectorId, body);
}

export async function refreshConnectorTokens(input: {
  connectorId: ConnectorId;
  metadata: OauthServerMetadata;
  clientId: string;
  clientSecret: string | null;
  refreshToken: string;
  fetchFn?: typeof fetch;
}): Promise<ConnectorTokenSet> {
  const connector = getConnector(input.connectorId);
  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    resource: connector.resource,
  });
  if (input.clientSecret) params.set("client_secret", input.clientSecret);
  const body = await postToken(input.metadata.tokenEndpoint, params, input.fetchFn ?? fetch);
  return parseTokenBody(input.connectorId, body);
}

export async function startConnectorOauth(input: {
  userId: string;
  connectorId: ConnectorId;
  origin: string;
  fetchFn?: typeof fetch;
}): Promise<{ authorizationUrl: string; state: string }> {
  const connector = getConnector(input.connectorId);
  if (!connector.isConfigured()) {
    throw new ConnectorOauthError(`${connector.name} is not configured`, 503);
  }
  const redirectUri = connectorCallbackUrl(input.origin, input.connectorId);
  const metadata = await discoverOauthMetadata(input.connectorId, input.fetchFn ?? fetch);
  const client = await resolveOauthClient({
    connectorId: input.connectorId,
    redirectUri,
    metadata,
    fetchFn: input.fetchFn,
  });
  const pkce = createPkcePair();
  const state = createConnectorOauthState({
    userId: input.userId,
    connectorId: input.connectorId,
  });
  const db = createScopedDb(input.userId);
  await db.insertConnectorOauthPending({
    connectorId: input.connectorId,
    state,
    codeVerifierEnc: encryptSecret(pkce.verifier),
    redirectUri,
    expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });
  return {
    authorizationUrl: buildAuthorizationUrl({
      metadata,
      clientId: client.clientId,
      redirectUri,
      state,
      challenge: pkce.challenge,
      connectorId: input.connectorId,
    }),
    state,
  };
}

export async function finishConnectorOauth(input: {
  userId: string;
  connectorId: ConnectorId;
  state: string;
  cookieState: string;
  code: string;
  fetchFn?: typeof fetch;
}): Promise<ConnectorTokenSet & { clientId: string }> {
  if (
    !verifyConnectorOauthState({
      state: input.state,
      cookieState: input.cookieState,
      userId: input.userId,
      connectorId: input.connectorId,
    })
  ) {
    throw new ConnectorOauthError("Invalid OAuth state", 400);
  }
  const db = createScopedDb(input.userId);
  const pending = await db.getConnectorOauthPending(input.state);
  if (!pending || pending.connectorId !== input.connectorId) {
    throw new ConnectorOauthError("Invalid OAuth state", 400);
  }
  if (pending.expiresAt.getTime() < Date.now()) {
    await db.deleteConnectorOauthPending(input.state);
    throw new ConnectorOauthError("OAuth state expired", 400);
  }
  const verifier = decryptSecret(pending.codeVerifierEnc);
  const metadata = await discoverOauthMetadata(input.connectorId, input.fetchFn ?? fetch);
  const client = await resolveOauthClient({
    connectorId: input.connectorId,
    redirectUri: pending.redirectUri,
    metadata,
    fetchFn: input.fetchFn,
  });
  const tokens = await exchangeAuthorizationCode({
    connectorId: input.connectorId,
    metadata,
    clientId: client.clientId,
    clientSecret: client.clientSecret,
    code: input.code,
    redirectUri: pending.redirectUri,
    verifier,
    fetchFn: input.fetchFn,
  });
  await db.deleteConnectorOauthPending(input.state);
  return { ...tokens, clientId: client.clientId };
}
