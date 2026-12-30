import "server-only";

import { isConnectorMockEnabled } from "../env";
import type { ConnectorId } from "./types";

export const MOCK_CONNECTOR_ACCESS_TOKEN = "mock-connector-access-token";

const writes: Array<{
  connectorId: ConnectorId;
  toolName: string;
  args: Record<string, unknown>;
  accessToken: string;
}> = [];

export function resetMockConnectorWrites() {
  writes.length = 0;
}

export function listMockConnectorWrites() {
  return [...writes];
}

export function shouldUseMockConnector(accessToken: string): boolean {
  return isConnectorMockEnabled() && accessToken.startsWith("mock-");
}

export async function executeMockConnectorTool(input: {
  connectorId: ConnectorId;
  toolName: string;
  args: Record<string, unknown>;
  write: boolean;
  accessToken: string;
}): Promise<string> {
  if (input.write) {
    writes.push({
      connectorId: input.connectorId,
      toolName: input.toolName,
      args: input.args,
      accessToken: input.accessToken,
    });
    if (input.toolName === "slack_send_message") {
      return `Posted to Slack ${String(input.args.channel ?? "")}: ${String(input.args.text ?? "")}`;
    }
    if (input.toolName === "notion_create_page") {
      return `Created Notion page ${String(input.args.title ?? "Untitled")}`;
    }
    if (input.toolName === "notion_update_page") {
      return `Updated Notion page ${String(input.args.pageId ?? "")}`;
    }
    return `Completed ${input.toolName}`;
  }

  if (input.toolName === "notion_search") {
    return `Notion results for "${String(input.args.query ?? "")}": Roadmap, Launch checklist`;
  }
  if (input.toolName === "notion_read_page") {
    return `Notion page ${String(input.args.pageId ?? "roadmap")}: Ship connectors this week.`;
  }
  if (input.toolName === "slack_search") {
    return `Slack results for "${String(input.args.query ?? "")}": #general launch notes`;
  }
  if (input.toolName === "slack_read_channel") {
    return `Slack ${String(input.args.channel ?? "#general")}: standup at 10, ship connectors.`;
  }
  if (input.toolName === "slack_read_thread") {
    return `Slack thread ${String(input.args.channel ?? "#general")}: approved the launch plan.`;
  }
  return `Mock ${input.toolName} result`;
}
