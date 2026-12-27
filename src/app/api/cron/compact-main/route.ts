import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { compactMain } from "@/lib/agent/main";
import { getDb } from "@/lib/db/client";
import { messages } from "@/lib/db/schema";
import { withCronSecret } from "@/lib/with-cron-secret";

export async function GET(request: Request) {
  return withCronSecret(request, async () => {
    return runWithGatewayAuth(request, async () => {
      const db = await getDb();
      const rows = await db.selectDistinct({ userId: messages.userId }).from(messages);
      const summaries = [];
      for (const row of rows) {
        const summary = await compactMain(row.userId);
        if (summary) summaries.push({ userId: row.userId, summary });
      }
      return Response.json({ compacted: summaries.length });
    });
  });
}

export async function POST(request: Request) {
  return GET(request);
}
