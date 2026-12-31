import {
  listPublicTaskAttachments,
  listPublicTaskScreenshots,
} from "@/lib/attachments/hydrate";
import { createScopedDb } from "@/lib/db/scoped";
import { workingTaskCount } from "@/lib/task-model";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const rows = await db.listTasks();
    const tasks = await Promise.all(
      rows.map(async (task) => ({
        ...task,
        attachments: await listPublicTaskAttachments(user.id, task.id),
        screenshots: await listPublicTaskScreenshots(user.id, task.id),
      })),
    );
    const working = workingTaskCount(rows);
    const active = rows.filter((task) => task.status === "in_progress").length;
    const awaiting = rows.filter(
      (task) => task.status === "needs_you" && !task.editRequested,
    ).length;
    return Response.json(
      { tasks, working, active, awaiting },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
