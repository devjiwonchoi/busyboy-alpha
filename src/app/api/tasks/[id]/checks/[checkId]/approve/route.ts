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
    if (check.kind !== "human") {
      return Response.json({ error: "Only a human check can be approved." }, { status: 409 });
    }
    if (check.status === "passed") {
      return Response.json({ error: "This check is already approved." }, { status: 409 });
    }
    const updated = await db.updateTaskCheck(check.id, {
      status: "passed",
      checkedAt: new Date(),
      howChecked: "You reviewed the evidence and approved it.",
      failure: null,
      editRequest: null,
    });
    if (!updated) {
      return Response.json({ error: "Could not approve this check." }, { status: 500 });
    }
    return Response.json({ check: await publicTaskCheck(db, updated) });
  });
}
