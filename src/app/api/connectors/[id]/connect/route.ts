import {
  ConnectorOauthError,
  connectorOauthStateCookie,
  startConnectorOauth,
} from "@/lib/connectors/oauth";
import { assertConnectorOauthUrl } from "@/lib/connectors/allowlist";
import { isConnectorId } from "@/lib/connectors/types";
import { publicAppOrigin } from "@/lib/env";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    if (!isConnectorId(id)) {
      return Response.json({ error: "Unknown connector" }, { status: 404 });
    }
    try {
      const started = await startConnectorOauth({
        userId: user.id,
        connectorId: id,
        origin: publicAppOrigin(request),
      });
      const authorizationUrl = assertConnectorOauthUrl(
        id,
        "authorization",
        started.authorizationUrl,
      ).toString();
      return new Response(null, {
        status: 302,
        headers: {
          Location: authorizationUrl,
          "Set-Cookie": connectorOauthStateCookie(started.state),
        },
      });
    } catch (error) {
      const status = error instanceof ConnectorOauthError ? error.status : 502;
      const message =
        error instanceof ConnectorOauthError
          ? error.message
          : "Could not start connector authorization";
      return Response.json({ error: message }, { status });
    }
  });
}
