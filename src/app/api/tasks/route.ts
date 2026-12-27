import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const rows = await db.listTasks();
    const active = rows.filter((task) =>
      ["approved", "running", "editing"].includes(task.status),
    ).length;
    const awaiting = rows.filter((task) => task.status === "pending_confirmation").length;
    return Response.json({ tasks: rows, active, awaiting });
  });
}
