import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { setMainLoopDriverForTests } from "@/lib/agent/main-loop";
import { setRoadmapDesignerForTests } from "@/lib/agent/project-roadmap";
import { GET as getProjects } from "@/app/api/projects/route";
import { GET as getTasks } from "@/app/api/tasks/route";
import { GET as getMessages } from "@/app/api/messages/route";
import { authedRequest } from "../helpers";
import { isOpenConfirmationDecision } from "@/lib/confirmation-card";
import { applyProjectPlanConfirmation } from "@/lib/projects";

async function send(content: string) {
  const db = createScopedDb("tester");
  const message = await db.insertMessage({
    role: "user",
    kind: "user",
    content,
  });
  await runMainRouter("tester", message.id);
  return db;
}

describe("core project flow regressions", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setMainLoopDriverForTests(null);
    setRoadmapDesignerForTests(null);
    delete process.env.BUSYBOY_GITHUB_MOCK;
  });

  it("stores and cards exactly the roadmap the model produced", async () => {
    const modelPlan = {
      goal: "Add a Local development section to README.md.",
      completionCriterion: "README.md documents pnpm install, pnpm dev, and env var names.",
      milestones: [
        {
          title: "Document local development in README.md",
          completionCriterion: "A pull request updates README.md.",
          tasks: [
            {
              key: "readme-local-development",
              intention: "Add the Local development section to README.md",
              endState: "A pull request edits README.md with the Local development section.",
              steps: ["Edit README.md", "Open a pull request"],
              dependsOn: null,
            },
          ],
        },
      ],
    };
    setMainLoopDriverForTests(async ({ tools }) => {
      const start = tools.start_project as unknown as {
        execute?: (args: Record<string, unknown>, options: unknown) => Promise<unknown>;
      };
      await start.execute?.(
        {
          name: "README Local Development",
          goal: modelPlan.goal,
          completionCriterion: modelPlan.completionCriterion,
          milestones: modelPlan.milestones,
        },
        { toolCallId: "1", messages: [] },
      );
      return "The roadmap is on the plan card.";
    });

    const db = await send(
      "Start a project on devjiwonchoi/busyboy-alpha: add a short Local development section to README.md that explains pnpm install, pnpm dev, and the required env var names (no secret values). Break it into milestones.",
    );
    const project = (await db.listListedProjects())[0]!;
    const plan = (await db.listProjectPlans(project.id))[0]!;
    expect(plan.goal).toBe(modelPlan.goal);
    expect(plan.completionCriterion).toBe(modelPlan.completionCriterion);
    expect(plan.milestones).toEqual([
      {
        title: modelPlan.milestones[0]!.title,
        completionCriterion: modelPlan.milestones[0]!.completionCriterion,
        tasks: [
          {
            key: "readme-local-development",
            intention: modelPlan.milestones[0]!.tasks[0]!.intention,
            endState: modelPlan.milestones[0]!.tasks[0]!.endState,
            steps: modelPlan.milestones[0]!.tasks[0]!.steps,
            dependsOn: null,
          },
        ],
      },
    ]);
    const card = (await db.listMainMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.projectPlanId === plan.id,
    );
    expect(card?.payload?.milestones).toEqual(plan.milestones);
    expect(JSON.stringify(card?.payload?.milestones)).not.toMatch(/Ship the first slice|Read README/);
  });

  it("returns an empty overview instead of an error when there are no projects", async () => {
    const tasks = await getTasks(authedRequest("http://localhost/api/tasks"));
    const projects = await getProjects(authedRequest("http://localhost/api/projects"));
    expect(tasks.status).toBe(200);
    expect(projects.status).toBe(200);
    expect(await tasks.json()).toMatchObject({ tasks: [] });
    expect(await projects.json()).toMatchObject({ projects: [], needsYou: [] });
  });

  it("includes milestone status on the overview after a project starts", async () => {
    const db = await send("Start a project: Plugin Alpha");
    const overview = await getProjects(authedRequest("http://localhost/api/projects"));
    const body = (await overview.json()) as {
      projects: Array<{
        name: string;
        milestones: Array<{ title: string; status: string }>;
      }>;
    };
    expect(body.projects[0]?.milestones[0]?.title).toBe("Deliver Plugin Alpha");
    expect(body.projects[0]?.milestones[0]?.status).toBeTruthy();
    expect((await db.listListedProjects())[0]?.name).toBe("Plugin Alpha");
  });

  it("posts a result card with the PR URL in main chat when a task is ready", async () => {
    process.env.BUSYBOY_GITHUB_MOCK = "1";
    const db = await send("Write a PR that documents local development");
    const task = (await db.listTasks())[0];
    const ready = await db.getTask(task!.id);
    expect(ready?.prUrl).toBeTruthy();
    const messages = await getMessages(authedRequest("http://localhost/api/messages"));
    const payload = (await messages.json()) as {
      messages: Array<{ kind: string; payload?: { prUrl?: string | null } }>;
    };
    expect(
      payload.messages.some(
        (row) => row.kind === "result" && row.payload?.prUrl === ready?.prUrl,
      ),
    ).toBe(true);
  });

  it("does not count resolved, canceled, or leftover confirmation cards as open decisions", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "안녕?",
      endState: "It should 안녕?",
      steps: ["Reply"],
      status: "canceled",
    });
    const card = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "It should 안녕?",
      taskId: task.id,
      payload: { end_state: "It should 안녕?", status: "needs_you" },
    });
    expect(
      isOpenConfirmationDecision({
        kind: card.kind,
        payload: card.payload,
        taskId: card.taskId,
        task,
      }),
    ).toBe(false);

    await send("Start a project: Hold Dock");
    const project = (await db.listListedProjects())[0]!;
    const plan = (await db.listProjectPlans(project.id))[0]!;
    if (plan.status === "needs_you") {
      await applyProjectPlanConfirmation("tester", plan.id, "approve");
    }
    const decided = (await db.listMainMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.projectPlanId === plan.id,
    );
    expect(
      isOpenConfirmationDecision({
        kind: "confirmation",
        payload: decided?.payload,
        planStatus: "approved",
      }),
    ).toBe(false);
  });
});
