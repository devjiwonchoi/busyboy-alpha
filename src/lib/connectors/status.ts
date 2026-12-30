import "server-only";

import { createScopedDb } from "../db/scoped";
import { listConnectors } from "./registry";
import type { ConnectorPublicStatus } from "./types";

export async function listConnectorStatuses(userId: string): Promise<ConnectorPublicStatus[]> {
  const db = createScopedDb(userId);
  const connections = await db.listConnectorConnections();
  return listConnectors().map((connector) => {
    const configured = connector.isConfigured();
    const connection = connections.find((row) => row.connectorId === connector.id);
    if (connection) {
      return {
        id: connector.id,
        name: connector.name,
        configured: true,
        status: connection.status === "needs_reconnect" ? "needs_reconnect" : "connected",
        accountName: connection.accountName,
      };
    }
    if (!configured) {
      return {
        id: connector.id,
        name: connector.name,
        configured: false,
        status: "not_configured",
        accountName: null,
      };
    }
    return {
      id: connector.id,
      name: connector.name,
      configured: true,
      status: "disconnected",
      accountName: null,
    };
  });
}

export function publicConnectorConnection(row: {
  connectorId: string;
  accountName: string;
  status: string;
}) {
  return {
    connectorId: row.connectorId,
    accountName: row.accountName,
    status: row.status,
  };
}
