import { hydratePublicTaskFiles } from "@/lib/attachments/hydrate";
import { createScopedDb } from "@/lib/db/scoped";
import { recoveringState } from "@/lib/needs-you-action";
import { workingTaskCount } from "@/lib/task-model";
import { reconcileUserTasks } from "@/lib/task-watchdog";
import { withAuth } from "@/lib/with-auth";

export const maxDuration = 30;

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    let rows;
    try {
      await reconcileUserTasks(user.id);
      rows = await db.listTasks();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load tasks.";
      return Response.json(
        { error: message },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    let tasks;
    try {
      tasks = await hydratePublicTaskFiles(user.id, rows);
    } catch {
      tasks = rows.map((task) => ({ ...task, attachments: [], screenshots: [] }));
    }
    tasks = tasks.map((task) => ({
      ...task,
      recovering: recoveringState(task),
    }));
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
