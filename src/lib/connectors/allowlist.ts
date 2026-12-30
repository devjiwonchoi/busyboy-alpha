import "server-only";

const ALLOWED_HOSTS = new Set([
  "mcp.notion.com",
  "mcp.slack.com",
  "slack.com",
  "api.slack.com",
  "www.notion.so",
  "api.notion.com",
]);

export class ConnectorNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectorNetworkError";
  }
}

export function assertAllowedConnectorUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConnectorNetworkError("Connector URL is invalid");
  }
  if (url.protocol !== "https:") {
    throw new ConnectorNetworkError("Connector URL must use HTTPS");
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new ConnectorNetworkError("Connector URL host is not allowed");
  }
  return url;
}

export async function connectorFetch(
  rawUrl: string,
  init: RequestInit = {},
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = assertAllowedConnectorUrl(rawUrl);
  return fetchFn(url, {
    ...init,
    redirect: "error",
  });
}

export function allowedConnectorHosts(): string[] {
  return [...ALLOWED_HOSTS];
}

const OAUTH_HOSTS: Record<
  "notion" | "slack",
  {
    issuer: string[];
    authorization: string[];
    token: string[];
    registration: string[];
  }
> = {
  notion: {
    issuer: ["mcp.notion.com"],
    authorization: ["mcp.notion.com"],
    token: ["mcp.notion.com"],
    registration: ["mcp.notion.com"],
  },
  slack: {
    issuer: ["mcp.slack.com"],
    authorization: ["slack.com"],
    token: ["slack.com"],
    registration: [],
  },
};

export function assertConnectorOauthUrl(
  connectorId: "notion" | "slack",
  kind: "issuer" | "authorization" | "token" | "registration",
  raw: string,
): URL {
  const url = assertAllowedConnectorUrl(raw);
  if (!OAUTH_HOSTS[connectorId][kind].includes(url.hostname)) {
    throw new ConnectorNetworkError("Connector OAuth host is not allowed");
  }
  return url;
}
