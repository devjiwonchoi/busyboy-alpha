import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { getCapturedUserGatewayApiKey } from "../ai-gateway-key";
import { getCachedOwnerGatewayApiKey } from "../owner-gateway-funding";

const OIDC_HEADER = "x-vercel-oidc-token";

type GatewayAuthStore = {
  oidcToken?: string;
};

const gatewayAuthStore = new AsyncLocalStorage<GatewayAuthStore>();

function trimToken(value: string | null | undefined): string | undefined {
  const token = value?.trim();
  return token ? token : undefined;
}

export function getCapturedGatewayOidcToken(): string | undefined {
  return trimToken(gatewayAuthStore.getStore()?.oidcToken);
}

export async function captureGatewayOidcToken(
  request?: Request,
): Promise<string | undefined> {
  const fromHeader = trimToken(request?.headers.get(OIDC_HEADER));
  if (fromHeader) return fromHeader;

  try {
    const { getVercelOidcToken } = await import("@vercel/oidc");
    const fromRuntime = trimToken(await getVercelOidcToken());
    if (fromRuntime) return fromRuntime;
  } catch {
    // Local/dev and missing request context fall through to the env token.
  }

  return trimToken(process.env.VERCEL_OIDC_TOKEN);
}

export async function runWithGatewayAuth<T>(
  request: Request | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const oidcToken = await captureGatewayOidcToken(request);
  return gatewayAuthStore.run({ oidcToken }, work);
}

export function runWithCapturedGatewayAuth<T>(
  oidcToken: string | undefined,
  work: () => Promise<T>,
): Promise<T> {
  return gatewayAuthStore.run({ oidcToken: trimToken(oidcToken) }, work);
}

export type GatewayAuthResolution = {
  source: "user" | "owner" | "env" | "oidc" | "default";
  apiKey?: string;
};

export function resolveGatewayAuth(oidcToken?: string): GatewayAuthResolution {
  const userKey = getCapturedUserGatewayApiKey();
  if (userKey) {
    return { source: "user", apiKey: userKey };
  }

  const ownerKey = getCachedOwnerGatewayApiKey();
  if (ownerKey) {
    return { source: "owner", apiKey: ownerKey };
  }

  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (apiKey) {
    return { source: "env", apiKey };
  }

  // @ai-sdk/gateway v4 resolves OIDC from request context / getVercelOidcToken().
  // after() can lose that context, so prefer a token captured before background work.
  const token = oidcToken?.trim() || getCapturedGatewayOidcToken();
  if (token) {
    return { source: "oidc", apiKey: token };
  }

  return { source: "default" };
}
