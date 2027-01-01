import { completeRunnerPairing } from "@/lib/runner/pairing";
import type { RunnerCapabilities } from "@/lib/db/schema";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { code?: unknown; name?: unknown; capabilities?: RunnerCapabilities }
    | null;
  const code = typeof body?.code === "string" ? body.code : "";
  const name = typeof body?.name === "string" ? body.name : "MacBook";
  const paired = await completeRunnerPairing({
    code,
    name,
    capabilities: body?.capabilities,
  });
  if (!paired) {
    return Response.json({ error: "Pairing code is invalid or expired." }, { status: 400 });
  }
  return Response.json({
    runnerId: paired.runnerId,
    token: paired.token,
  });
}
