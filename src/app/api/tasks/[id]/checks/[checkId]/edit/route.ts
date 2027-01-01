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
    const json = (await request.json().catch(() => null)) as { text?: string } | null;
    const text = json?.text?.trim() ?? "";
    if (!text) {
      return Response.json({ error: "Describe the changes." }, { status: 400 });
    }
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
      return Response.json({ error: "Only a human check can request changes." }, { status: 409 });
    }
    const updated = await db.updateTaskCheck(check.id, {
      status: "changes_requested",
      editRequest: text.slice(0, 4_000),
      failure: null,
    });
    if (!updated) {
      return Response.json({ error: "Could not save the requested changes." }, { status: 500 });
    }
    return Response.json({ check: await publicTaskCheck(db, updated) });
  });
}
