import { cleanupExpiredTempMemories } from "@/lib/db/scoped";
import { withCronSecret } from "@/lib/with-cron-secret";

export async function GET(request: Request) {
  return withCronSecret(request, async () => {
    const deleted = await cleanupExpiredTempMemories();
    return Response.json({ deleted });
  });
}

export async function POST(request: Request) {
  return GET(request);
}
