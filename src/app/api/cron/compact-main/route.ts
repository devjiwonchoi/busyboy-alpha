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
      let failed = 0;
      for (const row of rows) {
        try {
          const summary = await compactMain(row.userId);
          if (summary) summaries.push({ userId: row.userId, summary });
        } catch (error) {
          failed += 1;
          console.error("[busyboy] Memory compaction failed for user", row.userId, error);
        }
      }
      return Response.json({ compacted: summaries.length, failed });
    });
  });
}

export async function POST(request: Request) {
  return GET(request);
}
