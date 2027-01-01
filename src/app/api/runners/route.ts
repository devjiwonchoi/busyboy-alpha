import { createScopedDb } from "@/lib/db/scoped";
import { isHeartbeatFresh } from "@/lib/runner/route";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const now = new Date();
    const runners = (await createScopedDb(user.id).listRunners())
      .filter((row) => row.kind === "local")
      .map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind,
        live: isHeartbeatFresh(row, now),
        lastHeartbeatAt: row.lastHeartbeatAt?.toISOString() ?? null,
        clis: row.capabilities?.clis ?? [],
        limitHit: Boolean(row.capabilities?.limitHit),
        limitResetAt: row.capabilities?.limitResetAt ?? null,
      }));
    return Response.json({ runners });
  });
}
