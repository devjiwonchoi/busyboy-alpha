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
    const db = createScopedDb(user.id);
    const project = await db.insertProject({
      name: "Launch site",
      kind: "project",
      status: "active",
      repoFullName: "acme/site",
    });
    const repoWorkspace = await db.insertProject({
      name: "devjiwonchoi/busyboy-alpha",
      kind: "workspace",
      status: "active",
    });
    const fallback = await db.getOrCreateProject("default");
    const projectTask = await db.insertTask({
      projectId: project.id,
      intention: "Ship the launch checklist",
      shortTitle: "Ship the launch checklist",
      endState: "The launch checklist is published.",
      steps: ["Write the checklist"],
      status: "todo",
      repoFullName: "acme/site",
    });
    const repoTask = await db.insertTask({
      projectId: repoWorkspace.id,
      intention: "Update the alpha readme",
      shortTitle: "Update the alpha readme",
      endState: "The alpha readme is updated.",
      steps: ["Edit the readme"],
      status: "todo",
    });
    const oneOff = await db.insertTask({
      projectId: fallback.id,
      intention: "Send a one-off reminder",
      shortTitle: "Send a one-off reminder",
      endState: "The reminder is sent.",
      steps: ["Send the reminder"],
      status: "todo",
    });
    const connect = await db.insertTask({
      projectId: repoWorkspace.id,
      intention: "Open a repository pull request",
      shortTitle: "Open a repository pull request",
      endState: "The pull request is open.",
      steps: ["Open the pull request"],
      status: "needs_you",
    });
    await db.updateTask(connect.id, {
      currentStep: 1,
      result: "Connect GitHub to run this repository task.",
      loopError: "Connect GitHub to run this repository task.",
    });
    return Response.json({
      projectTask: projectTask.refNumber,
      repoTask: repoTask.refNumber,
      oneOff: oneOff.refNumber,
      connect: connect.refNumber,
    });
  });
}
