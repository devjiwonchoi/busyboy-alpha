import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runTaskResearchAndPlan } from "@/lib/agent/task-research";
import { runMainRouter } from "@/lib/agent/main";

describe("task research", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("saves a research brief and plans from it before align", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a launch checklist",
      endState: "Write a launch checklist",
      steps: ["Research related context", "Plan the end state"],
      status: "needs_you",
    });

    const result = await runTaskResearchAndPlan({
      userId: "tester",
      taskId: task.id,
      goal: "Write a launch checklist",
      memories: [],
      recentMessages: [],
    });

    const stored = await db.getTask(task.id);
    expect(result.brief.sources.length).toBeGreaterThan(0);
    expect(result.brief.sources[0]?.url).toMatch(/^https:\/\//);
    expect(stored?.researchBrief?.sources.length).toBeGreaterThan(0);
    expect(stored?.loopPhase).toBe("align");
    expect(stored?.endState.toLowerCase()).toContain("launch checklist");
    expect(stored?.steps.length).toBeGreaterThan(0);

    const phases = (await db.listTaskEvents(task.id))
      .filter((event) => event.type === "loop_phase")
      .map((event) => (event.payload as { phase?: string } | null)?.phase);
    expect(phases).toEqual(["intention", "research", "plan", "align"]);
  });

  it("skips unconnected Notion and Slack without failing research", async () => {
    const db = createScopedDb("tester");
    expect(await db.listConnectorConnections()).toEqual([]);
    const task = await db.insertTask({
      intention: "Summarize the launch notes",
      endState: "Summarize the launch notes",
      steps: ["Research related context"],
      status: "needs_you",
    });
    await expect(
      runTaskResearchAndPlan({
        userId: "tester",
        taskId: task.id,
        goal: "Summarize the launch notes",
        memories: [],
        recentMessages: [],
      }),
    ).resolves.toMatchObject({ tainted: true });
  });

  it("stores the research brief when start_task creates a task", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a launch checklist",
    });
    await runMainRouter("tester", message.id);
    const task = (await db.listTasks())[0];
    expect(task?.researchBrief?.sources.some((source) => source.url.includes("nextjs.org"))).toBe(
      true,
    );
    expect(task?.researchBrief?.practices.length).toBeGreaterThan(0);
  });
});
