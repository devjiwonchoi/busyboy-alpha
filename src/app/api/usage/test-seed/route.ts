import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { recordUsage } from "@/lib/usage";
import { withAuth } from "@/lib/with-auth";

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

export async function POST(request: Request) {
  if (!fixtureRouteEnabled()) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return withAuth(request, async (user) => {
    if (!fixtureRouteEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const json = (await request.json().catch(() => null)) as {
      costUsd?: unknown;
    } | null;
    const costUsd =
      typeof json?.costUsd === "number" && Number.isFinite(json.costUsd)
        ? Math.max(0, json.costUsd)
        : 5;
    await recordUsage({
      userId: user.id,
      role: "main",
      model: "mock/busyboy",
      inputTokens: 1,
      outputTokens: 1,
      costUsd,
      creditSource: "shared",
    });
    return Response.json({ ok: true, costUsd });
  });
}
