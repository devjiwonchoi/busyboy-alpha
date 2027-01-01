import { createScopedDb } from "@/lib/db/scoped";
import { resolveOwnedTask } from "@/lib/owned-task";
import { publicTaskCheck } from "@/lib/task-checks";
import { withAuth } from "@/lib/with-auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; checkId: string }> },
) {
  return withAuth(request, async (user) => {
    const { id, checkId } = await context.params;
    const db = createScopedDb(user.id);
    const task = await resolveOwnedTask(db, id);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const check = await db.getTaskCheck(checkId);
    if (!check || check.taskId !== task.id) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    if (check.status !== "failed") {
      return Response.json({ error: "Only a failed check can be retried." }, { status: 409 });
    }
    const updated = await db.updateTaskCheck(check.id, {
      status: "running",
      failure: null,
      checkedAt: null,
    });
    if (!updated) {
      return Response.json({ error: "Could not retry this check." }, { status: 500 });
    }
    return Response.json({ check: await publicTaskCheck(db, updated) });
  });
}
