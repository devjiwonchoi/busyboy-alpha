import { createScopedDb } from "@/lib/db/scoped";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { withAuth } from "@/lib/with-auth";

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

export async function POST(request: Request) {
  if (!fixtureRouteEnabled()) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return withAuth(request, async (user) => {
    if (!fixtureRouteEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const json = (await request.json().catch(() => null)) as {
      projectId?: string;
      taskId?: string;
      breakPlan?: boolean;
    } | null;
    const db = createScopedDb(user.id);
    const projectId = json?.projectId?.trim();
    if (!projectId) {
      return Response.json({ error: "projectId is required" }, { status: 400 });
    }
    const project = await db.getProject(projectId);
    if (!project) {
      return Response.json({ error: "Approved plan not found" }, { status: 404 });
    }
    const plans = await db.listProjectPlans(project.id);
    const approved = [...plans].reverse().find((plan) => plan.status === "approved");
    if (!approved) {
      return Response.json({ error: "Approved plan not found" }, { status: 404 });
    }
    if (json?.breakPlan) {
      await db.updateProjectPlan(approved.id, {
        milestones: [
          {
            title: "Changed after approval",
            completionCriterion: "Nope",
            tasks: [
              {
                key: "changed",
                intention: "Changed",
                endState: "Changed",
                steps: ["Changed"],
                dependsOn: null,
              },
            ],
          },
        ],
      });
    } else {
      await db.updateProjectPlan(approved.id, {
        approvedHash: null,
        approvedSnapshot: null,
      });
    }
    const tasks = (await db.listTasks()).filter((task) => task.projectId === project.id);
    const task =
      (json?.taskId ? tasks.find((row) => row.id === json.taskId) : null) ??
      tasks.find((row) => !row.parentTaskId) ??
      tasks[0];
    if (!task) {
      return Response.json({ error: "Task not found" }, { status: 404 });
    }
    await db.updateTask(task.id, {
      status: "needs_you",
      result: null,
      currentStep: 0,
      editRequested: false,
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: {
        taskId: task.id,
        intention: task.intention,
        end_state: task.endState,
        steps: task.steps,
        priority: task.priority,
        refNumber: task.refNumber ?? null,
        status: "needs_you",
      },
    });
    return Response.json({
      planId: approved.id,
      taskId: task.id,
      intention: task.intention,
    });
  });
}
