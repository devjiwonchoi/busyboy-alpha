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
      model?: unknown;
      autoTier?: unknown;
      inputTokens?: unknown;
      outputTokens?: unknown;
    } | null;
    const costUsd =
      typeof json?.costUsd === "number" && Number.isFinite(json.costUsd)
        ? Math.max(0, json.costUsd)
        : 5;
    const model =
      typeof json?.model === "string" && json.model.trim()
        ? json.model.trim()
        : "mock/busyboy";
    const autoTier =
      typeof json?.autoTier === "string" && json.autoTier.trim()
        ? json.autoTier.trim()
        : null;
    const inputTokens =
      typeof json?.inputTokens === "number" && Number.isFinite(json.inputTokens)
        ? Math.max(0, Math.round(json.inputTokens))
        : 1;
    const outputTokens =
      typeof json?.outputTokens === "number" && Number.isFinite(json.outputTokens)
        ? Math.max(0, Math.round(json.outputTokens))
        : 1;
    await recordUsage({
      userId: user.id,
      role: "main",
      model,
      inputTokens,
      outputTokens,
      costUsd,
      creditSource: "shared",
      autoTier,
    });
    return Response.json({ ok: true, costUsd, model, autoTier });
  });
}
