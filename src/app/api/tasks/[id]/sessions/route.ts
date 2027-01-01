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
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    const db = createScopedDb(user.id);
    const task = await resolveOwnedTask(db, id);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const sessions = await db.listTaskStepSessions(task.id);
    const payload = [];
    for (const session of sessions) {
      const artifacts = await db.listTaskStepArtifacts(session.id);
      payload.push(publicStepSession(session, artifacts));
    }
    return Response.json(
      { sessions: payload },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
