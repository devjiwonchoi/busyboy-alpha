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

export async function readMcpAccountName(input: {
  connectorId: ConnectorId;
  accessToken: string;
  fetchFn?: typeof fetch;
}): Promise<string | null> {
  try {
    if (input.connectorId === "notion") {
      const text = await callMcpTool({
        connectorId: "notion",
        accessToken: input.accessToken,
        names: ["notion-get-self", "notion-fetch"],
        args: input.connectorId === "notion" ? {} : { id: "self" },
        fetchFn: input.fetchFn,
      });
      const parsed = JSON.parse(text) as {
        user?: { name?: string; email?: string };
        workspace?: { name?: string };
        self?: { user?: { name?: string }; workspace?: { name?: string } };
      };
      return (
        parsed.user?.name?.trim() ||
        parsed.user?.email?.trim() ||
        parsed.workspace?.name?.trim() ||
        parsed.self?.user?.name?.trim() ||
        parsed.self?.workspace?.name?.trim() ||
        null
      );
    }
    return null;
  } catch {
    return null;
  }
}
