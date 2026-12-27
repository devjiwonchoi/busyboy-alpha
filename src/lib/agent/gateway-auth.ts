import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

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
