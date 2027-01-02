import { createScopedDb } from "@/lib/db/scoped";
import { resolveOwnedTask } from "@/lib/owned-task";
import { buildStepSession, resolveStepIndex } from "@/lib/step-session";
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
    const stepIndex = resolveStepIndex(task, stepId);
    if (stepIndex == null) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const url = new URL(request.url);
    const afterSeqRaw = url.searchParams.get("afterSeq");
    const afterSeq = afterSeqRaw ? Number.parseInt(afterSeqRaw, 10) : 0;
    const latestSeq = await db.maxTaskEventSeq(task.id);
    if (Number.isFinite(afterSeq) && afterSeq > 0 && latestSeq <= afterSeq) {
      return Response.json(
        {
          unchanged: true,
          latestSeq,
          status: task.status,
          currentStep: task.currentStep,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const [events, attachments] = await Promise.all([
      db.listTaskEvents(task.id),
      db.listAttachmentsForTaskIds([task.id]),
    ]);
    return Response.json(
      {
        latestSeq,
        task: {
          id: task.id,
          refNumber: task.refNumber,
          steps: task.steps,
          currentStep: task.currentStep,
          status: task.status,
          repoFullName: task.repoFullName,
        },
        session: buildStepSession({
          task,
          stepIndex,
          events,
          attachments,
        }),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
