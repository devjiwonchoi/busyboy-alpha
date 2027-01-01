import { createScopedDb } from "@/lib/db/scoped";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { replyProgressLabel } from "@/lib/reply-progress";
import { withAuth } from "@/lib/with-auth";

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (isProductionRuntime() || !isTestAuthEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const json = (await request.json().catch(() => null)) as { content?: string } | null;
    const content = json?.content?.trim() || "Stale pending reply";
    const createdAt = new Date(Date.now() - 60 * 60 * 1000);
    const db = createScopedDb(user.id);
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content,
      createdAt,
    });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: replyProgressLabel("working"),
      createdAt,
      payload: {
        replyProgress: true,
        inReplyTo: message.id,
        phase: "working",
      },
    });
    return Response.json({ id: message.id, content });
  });
}
