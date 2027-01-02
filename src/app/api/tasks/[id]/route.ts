import {
  listPublicTaskAttachments,
  listPublicTaskScreenshots,
} from "@/lib/attachments/hydrate";
import { createScopedDb } from "@/lib/db/scoped";
import { recoveringState } from "@/lib/needs-you-action";
import { TaskUpdateError, updateTaskFields } from "@/lib/task-updates";
import { reconcileUserTasks } from "@/lib/task-watchdog";
import { isTaskStalled } from "@/lib/tasks-list-data";
import { syncTaskProgress } from "@/lib/task-progress";
import { patchTaskSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export const dynamic = "force-dynamic";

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
    const live = new URL(request.url).searchParams.get("live") === "1";
    if (live) {
      const task = await resolveOwnedTask(db, id);
      if (!task || task.deletedAt) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }
      const [stepProgress, checks] = await Promise.all([
        db.listTaskSteps(task.id),
        db.listTaskProgressChecks(task.id),
      ]);
      return Response.json(
        {
          task: {
            ...task,
            recovering: recoveringState(task),
            stalled: isTaskStalled(task),
            stepProgress,
            checks,
          },
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    await reconcileUserTasks(user.id);
    const { reconcileActionCards } = await import("@/lib/task-lifecycle");
    await reconcileActionCards(user.id);
    const task = await resolveOwnedTask(db, id);
    if (!task || task.deletedAt) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const { fallbackShortTitle, shouldRefreshShortTitle } = await import("@/lib/short-title");
    if (shouldRefreshShortTitle(task.shortTitle, task)) {
      await db.updateTask(task.id, { shortTitle: fallbackShortTitle(task) });
    }
    const parent = task.parentTaskId ? await db.getTask(task.parentTaskId) : null;
    const children = await db.listChildTasks(task.id);
    const attachments = await listPublicTaskAttachments(user.id, task.id);
    const screenshots = await listPublicTaskScreenshots(user.id, task.id);
    const events = await db.listTaskEvents(task.id);
    const progress = await syncTaskProgress(user.id, task.id);
    const fresh = (await db.getTask(task.id)) ?? task;
    const { sanitizeNeedsYouCopy } = await import("@/lib/card-copy");
    const rawAction = progress?.action ?? fresh.needsYouAction ?? null;
    const needsYouAction =
      rawAction && typeof rawAction === "object" && "label" in rawAction && "reason" in rawAction
        ? sanitizeNeedsYouCopy(rawAction as { label: string; reason: string })
        : rawAction;
    return Response.json(
      {
        task: {
          ...fresh,
          attachments,
          screenshots,
          recovering: recoveringState(fresh),
          stalled: isTaskStalled(fresh),
          stepProgress: progress?.steps ?? [],
          checks: progress?.checks ?? [],
          needsYouAction,
        },
        parent,
        children,
        events: events.map((event) => ({
          type: event.type,
          createdAt: event.createdAt,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    const json = await request.json().catch(() => null);
    const parsed = patchTaskSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid task update" }, { status: 400 });
    }

    try {
      const task = await updateTaskFields(user.id, id, parsed.data);
      const db = createScopedDb(user.id);
      const parent = task?.parentTaskId ? await db.getTask(task.parentTaskId) : null;
      const children = task ? await db.listChildTasks(task.id) : [];
      return Response.json({ task, parent, children });
    } catch (error) {
      if (error instanceof TaskUpdateError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      const message = error instanceof Error ? error.message : "Update failed";
      return Response.json({ error: message }, { status: 409 });
    }
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { isTrustedMutationOrigin } = await import("@/lib/request-origin");
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const { id } = await context.params;
    try {
      const { deleteTask } = await import("@/lib/task-lifecycle");
      const task = await deleteTask(user.id, id);
      return Response.json({ task });
    } catch (error) {
      const { TaskLifecycleError } = await import("@/lib/task-lifecycle");
      if (error instanceof TaskLifecycleError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      const message = error instanceof Error ? error.message : "Delete failed";
      return Response.json({ error: message }, { status: 409 });
    }
  });
}
