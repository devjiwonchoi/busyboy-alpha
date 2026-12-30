import { createScopedDb } from "@/lib/db/scoped";
import { isConnectorMockEnabled, isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { encryptSecret } from "@/lib/settings-crypto";
import { MOCK_CONNECTOR_ACCESS_TOKEN } from "@/lib/connectors/mock";
import { isConnectorId } from "@/lib/connectors/types";
import { withAuth } from "@/lib/with-auth";

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (isProductionRuntime() || !isTestAuthEnabled() || !isConnectorMockEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const json = (await request.json().catch(() => null)) as
      | { connectorId?: string; accountName?: string; accountId?: string }
      | null;
    const connectorId = json?.connectorId?.trim() ?? "";
    if (!isConnectorId(connectorId)) {
      return Response.json({ error: "Unknown connector" }, { status: 400 });
    }
    const db = createScopedDb(user.id);
    const row = await db.upsertConnectorConnection({
      connectorId,
      accountName: json?.accountName?.trim() || `${connectorId}-test`,
      accountId: json?.accountId?.trim() || `${connectorId}-test-account`,
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
      refreshTokenEnc: encryptSecret("mock-connector-refresh-token"),
      status: "connected",
      rotateGeneration: true,
    });
    return Response.json({
      connectorId: row.connectorId,
      accountName: row.accountName,
      status: row.status,
    });
  });
}
