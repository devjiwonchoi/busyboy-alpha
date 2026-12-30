import "server-only";

import { isSlackConnectorConfigured } from "../env";
import type { ConnectorDefinition, ConnectorId } from "./types";

export const SLACK_USER_SCOPES = [
  "search:read.public",
  "search:read.private",
  "search:read.mpim",
  "search:read.im",
  "search:read.files",
  "search:read.users",
  "channels:history",
  "groups:history",
  "mpim:history",
  "im:history",
  "channels:read",
  "groups:read",
  "im:read",
  "mpim:read",
  "chat:write",
  "users:read",
] as const;

export const CONNECTORS: Record<ConnectorId, ConnectorDefinition> = {
  notion: {
    id: "notion",
    name: "Notion",
    mcpUrl: "https://mcp.notion.com/mcp",
    resource: "https://mcp.notion.com/mcp",
    authKind: "mcp-dcr",
    scopes: ["default"],
    isConfigured: () => true,
  },
  slack: {
    id: "slack",
    name: "Slack",
    mcpUrl: "https://mcp.slack.com/mcp",
    resource: "https://mcp.slack.com",
    authKind: "confidential-app",
    scopes: [...SLACK_USER_SCOPES],
    isConfigured: () => isSlackConnectorConfigured(),
  },
};

export function getConnector(id: ConnectorId): ConnectorDefinition {
  return CONNECTORS[id];
}

export function listConnectors(): ConnectorDefinition[] {
  return [CONNECTORS.notion, CONNECTORS.slack];
}
