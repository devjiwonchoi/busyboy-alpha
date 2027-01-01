import { createScopedDb } from "@/lib/db/scoped";
import { publicStepSession } from "@/lib/runner/step-session";
import { withAuth } from "@/lib/with-auth";

async function resolveOwnedTask(
  db: ReturnType<typeof createScopedDb>,
  id: string,
) {
  const byId = await db.getTask(id);
  if (byId) return byId;
  if (/^\d+$/.test(id.trim())) {
    return db.getTaskByRef(Number(id.trim()));
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; sessionId: string }> },
) {
  return withAuth(request, async (user) => {
    const { id, sessionId } = await context.params;
    const db = createScopedDb(user.id);
    const task = await resolveOwnedTask(db, id);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const session = await db.getTaskStepSession(sessionId);
    if (!session || session.taskId !== task.id) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const artifacts = await db.listTaskStepArtifacts(session.id);
    return Response.json(
      { session: publicStepSession(session, artifacts) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
