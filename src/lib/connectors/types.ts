export const CONNECTOR_IDS = ["notion", "slack"] as const;
export type ConnectorId = (typeof CONNECTOR_IDS)[number];

export type ConnectorAuthKind = "mcp-dcr" | "confidential-app";

export type ConnectorToolKind = "read" | "write";

export type ConnectorConnectionStatus =
  | "disconnected"
  | "connected"
  | "needs_reconnect"
  | "not_configured";

export type ConnectorDefinition = {
  id: ConnectorId;
  name: string;
  mcpUrl: string;
  resource: string;
  authKind: ConnectorAuthKind;
  scopes: string[];
  isConfigured: () => boolean;
};

export type ConnectorPublicStatus = {
  id: ConnectorId;
  name: string;
  configured: boolean;
  status: ConnectorConnectionStatus;
  accountName: string | null;
};

export type ConnectorTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scopes: string | null;
  accountName: string;
  accountId: string | null;
};

export type OauthServerMetadata = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  codeChallengeMethods: string[];
};

export function isConnectorId(value: string): value is ConnectorId {
  return (CONNECTOR_IDS as readonly string[]).includes(value);
}
