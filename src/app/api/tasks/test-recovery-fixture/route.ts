import { createScopedDb } from "@/lib/db/scoped";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { withAuth } from "@/lib/with-auth";

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

const RECONNECT_ATTEMPTS = [
  { what: "retry", outcome: "failed", at: "2027-01-01T00:00:00.000Z" },
  { what: "fresh_sandbox", outcome: "failed", at: "2027-01-01T00:01:00.000Z" },
  { what: "switch_runner", outcome: "failed", at: "2027-01-01T00:02:00.000Z" },
];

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
      researchNote?: boolean;
      githubConnected?: boolean;
      duplicateCard?: boolean;
      intention?: string;
      failedCheck?: boolean;
      jargonCard?: boolean;
    } | null;
    const db = createScopedDb(user.id);
    if (json?.researchNote) {
      const task = await db.insertTask({
        intention: "Summarize design research",
        endState: "The research note lists the findings.",
        steps: ["Read the notes", "Write the summary"],
        status: "done",
      });
      await db.updateTask(task.id, {
        result:
          "GitHub stars rose after the design tokens shipped. The note mentions GitHub tokens only as a research finding.",
        currentStep: 2,
      });
      return Response.json({
        taskId: task.id,
        refNumber: task.refNumber,
      });
    }
    if (json?.githubConnected) {
      await db.upsertGithubInstallation({
        installationId: "e2e-install",
        accountLogin: "e2e",
        accountType: "User",
      });
    }
    const task = await db.insertTask({
      intention: json?.intention?.trim() || "Daily task summary",
      endState: "Today's tasks are summarized",
      steps: ["Collect open tasks", "Write the summary"],
      status: json?.recovering ? "in_progress" : "needs_you",
      repoFullName: "acme/web-app",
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

    const { userHasGithubConnection, githubActionCopy } = await import(
      "@/lib/github-connection"
    );
    const copy = githubActionCopy(await userHasGithubConnection(user.id));
    const jargon = json?.jargonCard === true;
    const action = jargon
      ? {
          label:
            "Reset the task's saved branch reference so the runner can create a new branch",
          kind: "custom" as const,
          payload: {},
          reason:
            "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout.",
          attempts: RECONNECT_ATTEMPTS,
        }
      : {
          label: copy.label,
          kind: "reconnect_github" as const,
          payload: { href: "/settings" },
          reason:
            copy.label === "Connect GitHub"
              ? "GitHub is not connected, so BusyBoy can't read your open tasks."
              : "GitHub access expired, so BusyBoy can't read your open tasks.",
          attempts: RECONNECT_ATTEMPTS,
        };
    await db.updateTask(task.id, {
      needsYouAction: action,
    });

    const card = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: jargon
        ? "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout. Tried 14 recovery options"
        : action.reason,
      taskId: task.id,
      payload: {
        recoveryExhausted: true,
        title: jargon
          ? "Reset the task's saved branch reference so the runner can create a new branch"
          : `${action.label}?`,
        reason: jargon
          ? "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout."
          : action.reason,
        taskTitle: task.intention,
        taskId: task.id,
        refNumber: task.refNumber,
        needsYouAction: action,
        status: "needs_you",
      },
    });

    if (json?.duplicateCard) {
      await db.insertMessage({
        role: "assistant",
        kind: "confirmation",
        content: action.reason,
        taskId: task.id,
        payload: {
          recoveryExhausted: true,
          title: `${action.label}?`,
          reason: action.reason,
          taskTitle: task.intention,
          taskId: task.id,
          refNumber: task.refNumber,
          needsYouAction: action,
          status: "needs_you",
        },
      });
    }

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

    if (json?.failedCheck) {
      const { syncTaskProgress } = await import("@/lib/task-progress");
      await syncTaskProgress(user.id, task.id);
      const checks = await db.listTaskProgressChecks(task.id);
      const first = checks[0];
      if (first) {
        const { getDb } = await import("@/lib/db/client");
        const { taskChecks } = await import("@/lib/db/schema");
        const { and, eq } = await import("drizzle-orm");
        const sql = await getDb();
        await sql
          .update(taskChecks)
          .set({
            status: "failed",
            howChecked: "The homepage did not load.",
            checkedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(eq(taskChecks.userId, user.id), eq(taskChecks.id, first.id)));
      }
    }

    return Response.json({
      taskId: task.id,
      messageId: card.id,
      planMessageId,
      refNumber: task.refNumber,
    });
  });
}
