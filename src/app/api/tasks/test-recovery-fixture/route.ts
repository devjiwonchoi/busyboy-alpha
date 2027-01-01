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
      recovering?: boolean;
      extraPlan?: boolean;
    } | null;
    const db = createScopedDb(user.id);
    const task = await db.insertTask({
      intention: "Daily task summary",
      endState: "Today's tasks are summarized",
      steps: ["Collect open tasks", "Write the summary"],
      status: "needs_you",
    });
    await db.updateTask(task.id, {
      result: "GitHub access expired",
      currentStep: 1,
    });

    if (json?.recovering) {
      const recovering = await db.insertMessage({
        role: "assistant",
        kind: "status",
        content: "Recovering daily task summary…",
        taskId: task.id,
        payload: {
          recoveryState: "recovering",
          taskId: task.id,
          taskTitle: task.intention,
        },
      });
      return Response.json({
        taskId: task.id,
        recoveringMessageId: recovering.id,
      });
    }

    const card = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "GitHub access expired, so BusyBoy can't read your open tasks.",
      taskId: task.id,
      payload: {
        recoveryState: "exhausted",
        title: "Reconnect GitHub?",
        label: "Reconnect GitHub",
        reason: "GitHub access expired, so BusyBoy can't read your open tasks.",
        note: "Approve to reconnect GitHub and continue.",
        recoveryAttempts: 3,
        taskTitle: task.intention,
        taskId: task.id,
        refNumber: task.refNumber,
        needsYouAction: {
          label: "Reconnect GitHub",
          type: "reconnect_github",
          payload: { taskId: task.id },
        },
        status: "needs_you",
      },
    });

    let planMessageId: string | null = null;
    if (json?.extraPlan) {
      const planTask = await db.insertTask({
        intention: "Write local setup guide",
        endState: "New contributors can run the project locally.\nThe README lists setup steps.",
        steps: [
          "Read the README",
          "Install dependencies",
          "Run the app",
          "Verify tests",
          "Document setup",
        ],
        status: "needs_you",
      });
      const planCard = await db.insertMessage({
        role: "assistant",
        kind: "confirmation",
        content: planTask.endState,
        taskId: planTask.id,
        payload: {
          taskId: planTask.id,
          intention: planTask.intention,
          end_state: planTask.endState,
          steps: planTask.steps,
          refNumber: planTask.refNumber,
          status: "needs_you",
        },
      });
      planMessageId = planCard.id;
    }

    return Response.json({
      taskId: task.id,
      messageId: card.id,
      planMessageId,
      refNumber: task.refNumber,
    });
  });
}
