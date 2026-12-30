import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import { createScopedDb } from "../db/scoped";
import { decryptSecret, encryptSecret } from "../settings-crypto";
import { slackClientId, slackClientSecret } from "../env";
import { connectorFetch } from "./allowlist";
import { callMcpTool, ConnectorMcpError } from "./mcp";
import {
  executeMockConnectorTool,
  shouldUseMockConnector,
} from "./mock";
import {
  discoverOauthMetadata,
  refreshConnectorTokens,
  ConnectorOauthError,
} from "./oauth";
import { getConnector } from "./registry";
import type { ConnectorId, ConnectorToolKind } from "./types";

export const CONNECTOR_TOOL_NAMES = [
  "notion_search",
  "notion_read_page",
  "notion_create_page",
  "notion_update_page",
  "slack_search",
  "slack_read_channel",
  "slack_read_thread",
  "slack_send_message",
] as const;

export type ConnectorToolName = (typeof CONNECTOR_TOOL_NAMES)[number];

const WRITE_TOOLS = new Set<ConnectorToolName>([
  "notion_create_page",
  "notion_update_page",
  "slack_send_message",
]);

export function isConnectorToolName(value: string): value is ConnectorToolName {
  return (CONNECTOR_TOOL_NAMES as readonly string[]).includes(value);
}

export function connectorToolKind(name: ConnectorToolName): ConnectorToolKind {
  return WRITE_TOOLS.has(name) ? "write" : "read";
}

export function connectorIdForTool(name: ConnectorToolName): ConnectorId {
  return name.startsWith("slack_") ? "slack" : "notion";
}

export const connectorToolSchemas = {
  notion_search: z.object({ query: z.string().trim().min(1).max(500) }),
  notion_read_page: z.object({ pageId: z.string().trim().min(1).max(200) }),
  notion_create_page: z.object({
    title: z.string().trim().min(1).max(200),
    content: z.string().trim().min(1).max(8000),
    parentId: z.string().trim().max(200).optional(),
  }),
  notion_update_page: z.object({
    pageId: z.string().trim().min(1).max(200),
    content: z.string().trim().min(1).max(8000),
  }),
  slack_search: z.object({ query: z.string().trim().min(1).max(500) }),
  slack_read_channel: z.object({
    channel: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  slack_read_thread: z.object({
    channel: z.string().trim().min(1).max(200),
    threadTs: z.string().trim().min(1).max(80),
  }),
  slack_send_message: z.object({
    channel: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(4000),
  }),
} as const;

export class ConnectorToolError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ConnectorToolError";
    this.status = status;
  }
}

function mcpCallForTool(
  name: ConnectorToolName,
  args: Record<string, unknown>,
): { names: string[]; args: Record<string, unknown> } {
  switch (name) {
    case "notion_search":
      return { names: ["notion-search", "search"], args: { query: args.query } };
    case "notion_read_page":
      return { names: ["notion-fetch", "fetch"], args: { id: args.pageId } };
    case "notion_create_page":
      return {
        names: ["notion-create-pages", "notion-create-page"],
        args: {
          pages: [
            {
              properties: { title: args.title },
              content: args.content,
            },
          ],
          parent: args.parentId ? { page_id: args.parentId } : undefined,
        },
      };
    case "notion_update_page":
      return {
        names: ["notion-update-page", "notion-update-pages"],
        args: { page_id: args.pageId, content: args.content },
      };
    case "slack_search":
      return {
        names: ["slack_search_messages", "slack_search", "search_messages"],
        args: { query: args.query },
      };
    case "slack_read_channel":
      return {
        names: ["slack_read_channel", "slack_get_channel_history"],
        args: { channel_id: args.channel, limit: args.limit ?? 20 },
      };
    case "slack_read_thread":
      return {
        names: ["slack_read_thread", "slack_get_thread"],
        args: { channel_id: args.channel, thread_ts: args.threadTs },
      };
    case "slack_send_message":
      return {
        names: ["slack_send_message", "slack_post_message"],
        args: { channel_id: args.channel, text: args.text },
      };
  }
}

async function slackApiFallback(input: {
  accessToken: string;
  toolName: ConnectorToolName;
  args: Record<string, unknown>;
  fetchFn: typeof fetch;
}): Promise<string> {
  const headers = {
    Authorization: `Bearer ${input.accessToken}`,
    "Content-Type": "application/json; charset=utf-8",
  };
  const call = async (method: string, params: Record<string, string>) => {
    const url = new URL(`https://slack.com/api/${method}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await connectorFetch(url.toString(), { headers }, input.fetchFn);
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || body?.ok === false) {
      const error = typeof body?.error === "string" ? body.error : "slack_api_error";
      if (error === "invalid_auth" || error === "token_revoked" || error === "not_authed") {
        throw new ConnectorOauthError("REAUTH_REQUIRED", 401);
      }
      throw new ConnectorToolError(`Slack request failed: ${error}`, 502);
    }
    return body ?? {};
  };

  if (input.toolName === "slack_search") {
    const body = await call("search.messages", { query: String(input.args.query ?? "") });
    return JSON.stringify(body.messages ?? body);
  }
  if (input.toolName === "slack_read_channel") {
    const body = await call("conversations.history", {
      channel: String(input.args.channel ?? ""),
      limit: String(input.args.limit ?? 20),
    });
    return JSON.stringify(body.messages ?? body);
  }
  if (input.toolName === "slack_read_thread") {
    const body = await call("conversations.replies", {
      channel: String(input.args.channel ?? ""),
      ts: String(input.args.threadTs ?? ""),
    });
    return JSON.stringify(body.messages ?? body);
  }
  if (input.toolName === "slack_send_message") {
    const body = await call("chat.postMessage", {
      channel: String(input.args.channel ?? ""),
      text: String(input.args.text ?? ""),
    });
    return JSON.stringify({ ok: true, ts: body.ts ?? null });
  }
  throw new ConnectorToolError("Slack fallback does not support this tool", 400);
}

export type ConnectorConnectionSnapshot = {
  id: string;
  generation: number;
  accountId: string | null;
};

export type BoundConnectorCredential = ConnectorConnectionSnapshot & {
  accessToken: string;
};

type ConnectorConnectionRow = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createScopedDb>["getConnectorConnection"]>>
>;

let connectorWriteTokenSelectHook: (() => Promise<void>) | null = null;

export function setConnectorWriteTokenSelectHookForTests(
  hook: (() => Promise<void>) | null,
) {
  if (process.env.VITEST !== "true") {
    throw new Error("Connector write token hook is test-only");
  }
  connectorWriteTokenSelectHook = hook;
}

function connectionMatchesSnapshot(
  connection: ConnectorConnectionRow | null,
  snapshot: ConnectorConnectionSnapshot,
): connection is ConnectorConnectionRow {
  return Boolean(
    connection &&
      connection.status === "connected" &&
      connection.id === snapshot.id &&
      connection.generation === snapshot.generation &&
      (connection.accountId ?? null) === (snapshot.accountId ?? null),
  );
}

async function accessTokenFromConnection(
  userId: string,
  connectorId: ConnectorId,
  connection: ConnectorConnectionRow,
  fetchFn: typeof fetch,
): Promise<string> {
  const db = createScopedDb(userId);
  if (connection.status === "needs_reconnect") {
    throw new ConnectorToolError(
      `${getConnector(connectorId).name} needs reconnect`,
      409,
    );
  }
  const accessToken = decryptSecret(connection.accessTokenEnc);
  if (shouldUseMockConnector(accessToken)) return accessToken;

  const expiresAt = connection.tokenExpiresAt?.getTime() ?? 0;
  const needsRefresh = Boolean(connection.refreshTokenEnc) && expiresAt > 0 && expiresAt < Date.now() + 60_000;
  if (!needsRefresh) return accessToken;

  try {
    const metadata = await discoverOauthMetadata(connectorId, fetchFn);
    const refreshed = await refreshConnectorTokens({
      connectorId,
      metadata,
      clientId: connection.clientId || (connectorId === "slack" ? slackClientId() : ""),
      clientSecret: connectorId === "slack" ? slackClientSecret() : null,
      refreshToken: decryptSecret(connection.refreshTokenEnc!),
      fetchFn,
    });
    const saved = await db.updateConnectorTokensIfGeneration({
      connectorId,
      connectionId: connection.id,
      generation: connection.generation,
      accessTokenEnc: encryptSecret(refreshed.accessToken),
      refreshTokenEnc: refreshed.refreshToken
        ? encryptSecret(refreshed.refreshToken)
        : connection.refreshTokenEnc,
      tokenExpiresAt: refreshed.expiresAt,
      scopes: refreshed.scopes ?? connection.scopes,
      clientId: connection.clientId,
    });
    if (!saved) {
      throw new ConnectorToolError(
        "Connector approval no longer matches the connected workspace",
        409,
      );
    }
    return refreshed.accessToken;
  } catch (error) {
    if (error instanceof ConnectorOauthError && error.message === "REAUTH_REQUIRED") {
      await db.markConnectorNeedsReconnect(connectorId);
      throw new ConnectorToolError(
        `${getConnector(connectorId).name} needs reconnect`,
        409,
      );
    }
    throw error;
  }
}

export async function getValidAccessToken(
  userId: string,
  connectorId: ConnectorId,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const connection = await createScopedDb(userId).getConnectorConnection(connectorId);
  if (!connection) {
    throw new ConnectorToolError(`${getConnector(connectorId).name} is not connected`, 409);
  }
  return accessTokenFromConnection(userId, connectorId, connection, fetchFn);
}

export async function selectBoundConnectorCredential(input: {
  userId: string;
  connectorId: ConnectorId;
  snapshot: ConnectorConnectionSnapshot;
  fetchFn?: typeof fetch;
}): Promise<BoundConnectorCredential> {
  if (connectorWriteTokenSelectHook) {
    await connectorWriteTokenSelectHook();
  }
  const connection = await createScopedDb(input.userId).getConnectorConnection(input.connectorId);
  if (!connectionMatchesSnapshot(connection, input.snapshot)) {
    throw new ConnectorToolError(
      "Connector approval no longer matches the connected workspace",
      409,
    );
  }
  const accessToken = await accessTokenFromConnection(
    input.userId,
    input.connectorId,
    connection,
    input.fetchFn ?? fetch,
  );
  return {
    id: connection.id,
    generation: connection.generation,
    accountId: connection.accountId ?? null,
    accessToken,
  };
}

export async function executeConnectorTool(input: {
  userId: string;
  toolName: ConnectorToolName;
  args: Record<string, unknown>;
  allowWrite?: boolean;
  connectionSnapshot?: ConnectorConnectionSnapshot;
  boundCredential?: BoundConnectorCredential;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const schema = connectorToolSchemas[input.toolName];
  const parsed = schema.safeParse(input.args);
  if (!parsed.success) {
    throw new ConnectorToolError("Invalid connector tool arguments", 400);
  }
  const kind = connectorToolKind(input.toolName);
  if (kind === "write" && !input.allowWrite) {
    throw new ConnectorToolError("Connector writes require approval", 409);
  }
  const connectorId = connectorIdForTool(input.toolName);
  let accessToken: string;
  if (kind === "write") {
    const snapshot = input.connectionSnapshot;
    if (!snapshot) {
      throw new ConnectorToolError(
        "Connector approval no longer matches the connected workspace",
        409,
      );
    }
    if (input.boundCredential) {
      if (
        input.boundCredential.id !== snapshot.id ||
        input.boundCredential.generation !== snapshot.generation ||
        (input.boundCredential.accountId ?? null) !== (snapshot.accountId ?? null)
      ) {
        throw new ConnectorToolError(
          "Connector approval no longer matches the connected workspace",
          409,
        );
      }
      accessToken = input.boundCredential.accessToken;
    } else {
      accessToken = (
        await selectBoundConnectorCredential({
          userId: input.userId,
          connectorId,
          snapshot,
          fetchFn: input.fetchFn,
        })
      ).accessToken;
    }
  } else {
    accessToken = await getValidAccessToken(input.userId, connectorId, input.fetchFn);
  }
  if (shouldUseMockConnector(accessToken)) {
    return executeMockConnectorTool({
      connectorId,
      toolName: input.toolName,
      args: parsed.data as Record<string, unknown>,
      write: kind === "write",
      accessToken,
    });
  }

  const mapped = mcpCallForTool(input.toolName, parsed.data as Record<string, unknown>);
  try {
    return await callMcpTool({
      connectorId,
      accessToken,
      names: mapped.names,
      args: mapped.args,
      fetchFn: input.fetchFn,
    });
  } catch (error) {
    if (error instanceof ConnectorMcpError && /401|unauthorized|invalid.?token/i.test(error.message)) {
      await createScopedDb(input.userId).markConnectorNeedsReconnect(connectorId);
      throw new ConnectorToolError(
        `${getConnector(connectorId).name} needs reconnect`,
        409,
      );
    }
    if (connectorId === "slack") {
      return slackApiFallback({
        accessToken,
        toolName: input.toolName,
        args: parsed.data as Record<string, unknown>,
        fetchFn: input.fetchFn ?? fetch,
      });
    }
    throw error;
  }
}

export type ConnectorWritePreview = {
  summary: string;
  destination: string;
  body: string;
};

function canonicalArgs(args: Record<string, unknown>): string {
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(args).sort()) {
    ordered[key] = args[key];
  }
  return JSON.stringify(ordered);
}

export function hashConnectorArgs(
  toolName: string,
  args: Record<string, unknown>,
): string {
  return createHash("sha256")
    .update(`${toolName}\n${canonicalArgs(args)}`)
    .digest("hex");
}

export function previewConnectorWrite(
  toolName: ConnectorToolName,
  args: Record<string, unknown>,
  accountName?: string | null,
): ConnectorWritePreview {
  if (toolName === "slack_send_message") {
    const channel = String(args.channel ?? "").replace(/^#/, "") || "unknown";
    const body = String(args.text ?? "");
    return {
      summary: `Post to Slack #${channel}: ${body}`,
      destination: `Slack #${channel}`,
      body,
    };
  }
  if (toolName === "notion_create_page") {
    const title = String(args.title ?? "Untitled");
    const parentId = typeof args.parentId === "string" ? args.parentId.trim() : "";
    const workspace = accountName?.trim()
      ? `Notion workspace (${accountName.trim()})`
      : "Notion workspace";
    const destination = parentId ? `Notion parent ${parentId}` : workspace;
    const body = String(args.content ?? "");
    return {
      summary: `Create Notion page “${title}” in ${destination}: ${body}`,
      destination,
      body,
    };
  }
  if (toolName === "notion_update_page") {
    const pageId = String(args.pageId ?? "");
    const body = String(args.content ?? "");
    return {
      summary: `Update Notion page ${pageId}: ${body}`,
      destination: `Notion page ${pageId}`,
      body,
    };
  }
  return {
    summary: `Run ${toolName}`,
    destination: toolName,
    body: canonicalArgs(args),
  };
}

export function summarizeWrite(toolName: ConnectorToolName, args: Record<string, unknown>): string {
  return previewConnectorWrite(toolName, args).summary;
}
