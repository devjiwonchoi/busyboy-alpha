import { createScopedDb } from "@/lib/db/scoped";
import { resolveOwnedTask } from "@/lib/owned-task";
import { publicTaskCheck } from "@/lib/task-checks";
import { withAuth } from "@/lib/with-auth";

export async function GET(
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
    const updatedAt = check.updatedAt.toISOString();
    const since = new URL(request.url).searchParams.get("updatedAt");
    if (since && since === updatedAt) {
      return Response.json(
        { unchanged: true, status: check.status, updatedAt },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return Response.json(
      {
        task: {
          id: task.id,
          refNumber: task.refNumber,
          endState: task.endState,
          repoFullName: task.repoFullName,
          status: task.status,
        },
        check: {
          ...(await publicTaskCheck(db, check)),
          updatedAt,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
