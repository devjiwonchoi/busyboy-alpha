import { createScopedDb } from "@/lib/db/scoped";
import { encryptSecret } from "@/lib/settings-crypto";
import { readMcpAccountIdentity } from "@/lib/connectors/mcp";
import {
  CONNECTOR_OAUTH_STATE_COOKIE,
  ConnectorOauthError,
  clearConnectorOauthStateCookie,
  finishConnectorOauth,
  readCookie,
} from "@/lib/connectors/oauth";
import { isConnectorId } from "@/lib/connectors/types";
import { publicAppOrigin } from "@/lib/env";
import { withAuth } from "@/lib/with-auth";

function redirectSettings(request: Request, error?: string): Response {
  const url = new URL("/settings", publicAppOrigin(request));
  if (error) url.searchParams.set("connectorError", error);
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      "Set-Cookie": clearConnectorOauthStateCookie(),
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    if (!isConnectorId(id)) {
      return Response.json({ error: "Unknown connector" }, { status: 404 });
    }

    const url = new URL(request.url);
    const oauthError = url.searchParams.get("error")?.trim();
    if (oauthError) {
      return redirectSettings(request, "Connector authorization was cancelled");
    }
    const code = url.searchParams.get("code")?.trim() ?? "";
    const state = url.searchParams.get("state") ?? "";
    const cookieState = readCookie(request, CONNECTOR_OAUTH_STATE_COOKIE);
    if (!code) {
      return Response.json({ error: "OAuth code is required" }, { status: 400 });
    }

    try {
      const tokens = await finishConnectorOauth({
        userId: user.id,
        connectorId: id,
        state,
        cookieState,
        code,
      });
      const identity = await readMcpAccountIdentity({
        connectorId: id,
        accessToken: tokens.accessToken,
      });
      const accountName = identity.accountName || tokens.accountName;
      const db = createScopedDb(user.id);
      await db.upsertConnectorConnection({
        connectorId: id,
        accountName,
        accountId: identity.accountId || tokens.accountId,
        accessTokenEnc: encryptSecret(tokens.accessToken),
        refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : null,
        tokenExpiresAt: tokens.expiresAt,
        scopes: tokens.scopes,
        status: "connected",
        clientId: tokens.clientId,
        rotateGeneration: true,
      });
      return redirectSettings(request);
    } catch (error) {
      const status = error instanceof ConnectorOauthError ? error.status : 403;
      const message =
        error instanceof ConnectorOauthError
          ? error.message
          : "Connector authorization failed";
      if (status === 400) {
        return Response.json({ error: message }, { status });
      }
      return redirectSettings(request, message);
    }
  });
}
