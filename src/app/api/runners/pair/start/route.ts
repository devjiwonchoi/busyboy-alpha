import { startRunnerPairing } from "@/lib/runner/pairing";
import { withAuth } from "@/lib/with-auth";

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    const pairing = await startRunnerPairing(user.id);
    return Response.json(pairing);
  });
}
