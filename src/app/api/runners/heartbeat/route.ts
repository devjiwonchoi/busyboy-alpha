import { createScopedDb } from "@/lib/db/scoped";
import type { RunnerCapabilities } from "@/lib/db/schema";
import { bearerToken, runnerFromToken } from "@/lib/runner/pairing";

export async function POST(request: Request) {
  const runner = await runnerFromToken(bearerToken(request));
  if (!runner) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as
    | { capabilities?: RunnerCapabilities }
    | null;
  const updated = await createScopedDb(runner.userId).heartbeatRunner(runner.id, {
    lastHeartbeatAt: new Date(),
    capabilities: body?.capabilities ?? runner.capabilities ?? {},
  });
  if (!updated) {
    return Response.json({ error: "Runner not found" }, { status: 404 });
  }
  return Response.json({
    ok: true,
    runnerId: updated.id,
    lastHeartbeatAt: updated.lastHeartbeatAt?.toISOString() ?? null,
  });
}
