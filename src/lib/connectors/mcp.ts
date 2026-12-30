import "server-only";

import { createMCPClient } from "@ai-sdk/mcp";
import { connectorFetch } from "./allowlist";
import { getConnector } from "./registry";
import type { ConnectorId } from "./types";

export class ConnectorMcpError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "ConnectorMcpError";
    this.status = status;
  }
}

function textFromToolResult(result: unknown): string {
  const record = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  const content = Array.isArray(record.content) ? record.content : [];
  const parts = content
    .map((block) => {
      if (!block || typeof block !== "object") return "";
      const item = block as { type?: unknown; text?: unknown };
      return item.type === "text" && typeof item.text === "string" ? item.text.trim() : "";
    })
    .filter(Boolean);
  const text = parts.join("\n").trim();
  if (record.isError === true) {
    throw new ConnectorMcpError(text || "Connector tool failed", 502);
  }
  return text || "(empty result)";
}

export async function callMcpTool(input: {
  connectorId: ConnectorId;
  accessToken: string;
  names: string[];
  args: Record<string, unknown>;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const connector = getConnector(input.connectorId);
  const fetchFn = input.fetchFn ?? fetch;
  const client = await createMCPClient({
    transport: {
      type: "http",
      url: connector.mcpUrl,
      headers: { Authorization: `Bearer ${input.accessToken}` },
      redirect: "error",
      fetch: ((url, init) =>
        connectorFetch(String(url), init ?? {}, fetchFn)) as typeof fetch,
    },
  });
  try {
    const listed = await client.listTools();
    const available = new Set((listed.tools ?? []).map((tool) => tool.name));
    const name = input.names.find((candidate) => available.has(candidate));
    if (!name) {
      throw new ConnectorMcpError(
        `${connector.name} does not expose ${input.names[0] ?? "the requested tool"}`,
        502,
      );
    }
    const result = await client.callTool({
      name,
      arguments: input.args,
    });
    return textFromToolResult(result);
  } finally {
    await client.close().catch(() => undefined);
  }
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function readMcpAccountIdentity(input: {
  connectorId: ConnectorId;
  accessToken: string;
  fetchFn?: typeof fetch;
}): Promise<{ accountName: string | null; accountId: string | null }> {
  try {
    if (input.connectorId !== "notion") {
      return { accountName: null, accountId: null };
    }
    const text = await callMcpTool({
      connectorId: "notion",
      accessToken: input.accessToken,
      names: ["notion-get-self", "notion-fetch"],
      args: {},
      fetchFn: input.fetchFn,
    });
    const parsed = JSON.parse(text) as {
      user?: { id?: string; name?: string; email?: string };
      workspace?: { id?: string; name?: string };
      bot?: { workspace_id?: string; workspace_name?: string };
      self?: {
        user?: { id?: string; name?: string };
        workspace?: { id?: string; name?: string };
      };
    };
    return {
      accountName:
        readString(parsed.workspace?.name) ||
        readString(parsed.bot?.workspace_name) ||
        readString(parsed.self?.workspace?.name) ||
        readString(parsed.user?.name) ||
        readString(parsed.user?.email) ||
        readString(parsed.self?.user?.name),
      accountId:
        readString(parsed.workspace?.id) ||
        readString(parsed.bot?.workspace_id) ||
        readString(parsed.self?.workspace?.id) ||
        readString(parsed.user?.id) ||
        readString(parsed.self?.user?.id),
    };
  } catch {
    return { accountName: null, accountId: null };
  }
}

export async function readMcpAccountName(input: {
  connectorId: ConnectorId;
  accessToken: string;
  fetchFn?: typeof fetch;
}): Promise<string | null> {
  return (await readMcpAccountIdentity(input)).accountName;
}
