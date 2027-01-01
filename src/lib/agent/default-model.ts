import "server-only";

import { gatewayModel, sharedCreditModel } from "../env";
import { resolveGatewayAuth, type GatewayAuthResolution } from "./gateway-auth";

export function defaultModelForAuthSource(
  source: GatewayAuthResolution["source"],
): string {
  return source === "user" ? gatewayModel() : sharedCreditModel();
}

export function defaultModelForCurrentAuth(oidcToken?: string): string {
  return defaultModelForAuthSource(resolveGatewayAuth(oidcToken).source);
}

export function isSharedCreditAuth(oidcToken?: string): boolean {
  return resolveGatewayAuth(oidcToken).source !== "user";
}
