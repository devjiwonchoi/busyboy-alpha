import { getAttachmentBytes, assertOwnedStorageKey } from "@/lib/attachments/storage";
import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; sessionId: string; artifactId: string }> },
) {
  return withAuth(request, async (user) => {
    const { id, sessionId, artifactId } = await context.params;
    const db = createScopedDb(user.id);
    const task = (await db.getTask(id)) ??
      (/^\d+$/.test(id.trim()) ? await db.getTaskByRef(Number(id.trim())) : null);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const session = await db.getTaskStepSession(sessionId);
    const artifact = await db.getTaskStepArtifact(artifactId);
    if (
      !session ||
      session.taskId !== task.id ||
      !artifact ||
      artifact.sessionId !== session.id
    ) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    let storageKey: string;
    try {
      storageKey = assertOwnedStorageKey(user.id, artifact.id, artifact.storageKey);
    } catch {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const bytes = await runWithGatewayAuth(request, () => getAttachmentBytes(storageKey));
    if (!bytes) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": artifact.contentType,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${artifact.name.replaceAll('"', "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
