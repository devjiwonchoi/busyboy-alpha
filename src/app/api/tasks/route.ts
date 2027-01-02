import { hydratePublicTaskFiles } from "@/lib/attachments/hydrate";
import { createScopedDb } from "@/lib/db/scoped";
import { recoveringState } from "@/lib/needs-you-action";
import { workingTaskCount } from "@/lib/task-model";
import { reconcileUserTasks } from "@/lib/task-watchdog";
import { syncTasksForList } from "@/lib/tasks-list-sync";
import { withAuth } from "@/lib/with-auth";

export const maxDuration = 30;

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    let rows: Awaited<ReturnType<typeof syncTasksForList>>["tasks"] = [];
    let needsYou: Awaited<ReturnType<typeof syncTasksForList>>["needsYou"] = [];
    try {
      await reconcileUserTasks(user.id);
      const synced = await syncTasksForList(user.id);
      rows = synced.tasks;
      needsYou = synced.needsYou.map((row) =>
        row.taskId
          ? {
              ...row,
              actionHref:
                rows.find((task) => task.id === row.taskId)?.actionHref ??
                row.actionHref,
            }
          : row,
      );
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
    const db = createScopedDb(user.id);
    const projectsById = new Map((await db.listProjects()).map((project) => [project.id, project]));
    tasks = await Promise.all(
      tasks.map(async (task) => {
        const [stepProgress, checks] = await Promise.all([
          db.listTaskSteps(task.id),
          db.listTaskProgressChecks(task.id),
        ]);
        const { sanitizeNeedsYouCopy } = await import("@/lib/card-copy");
        const rawAction = task.needsYouAction;
        const needsYouAction =
          rawAction &&
          typeof rawAction === "object" &&
          "label" in rawAction &&
          "reason" in rawAction
            ? sanitizeNeedsYouCopy(rawAction as { label: string; reason: string })
            : rawAction;
        const project = task.projectId ? projectsById.get(task.projectId) : undefined;
        return {
          ...task,
          recovering: recoveringState(task),
          stepProgress,
          checks,
          needsYouAction,
          projectKind: project?.kind ?? null,
          projectName: project?.name ?? null,
          projectRepoFullName: project?.repoFullName ?? null,
        };
      }),
    );
    const working = workingTaskCount(rows);
    const active = rows.filter((task) => task.status === "in_progress").length;
    const seenNeedsYou = new Set<string>();
    needsYou = needsYou.filter((row) => {
      const key = row.taskId?.trim() || `row:${row.id}`;
      if (seenNeedsYou.has(key)) return false;
      seenNeedsYou.add(key);
      return true;
    });
    const awaiting = needsYou.length;
    return Response.json(
      { tasks, needsYou, working, active, awaiting },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
