import { createScopedDb } from "@/lib/db/scoped";
import { resolveOwnedTask } from "@/lib/owned-task";
import { publicStepSession } from "@/lib/runner/step-session";
import { resolveTaskStepSession } from "@/lib/task-checks";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; stepId: string }> },
) {
  return withAuth(request, async (user) => {
    const { id, stepId } = await context.params;
    const db = createScopedDb(user.id);
    const task = await resolveOwnedTask(db, id);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const session = await resolveTaskStepSession(db, task, stepId);
    if (!session) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const artifacts = await db.listTaskStepArtifacts(session.id);
    return Response.json(
      {
        task: {
          id: task.id,
          refNumber: task.refNumber,
          steps: task.steps,
          currentStep: task.currentStep,
          status: task.status,
          repoFullName: task.repoFullName,
        },
        session: publicStepSession(session, artifacts),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
