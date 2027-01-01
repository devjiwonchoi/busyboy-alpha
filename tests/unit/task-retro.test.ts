import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { recordTaskRetro, writeTaskRetro } from "@/lib/retros";
import { runTaskResearchAndPlan } from "@/lib/agent/task-research";

describe("task retro", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("writes a retro from the task history instead of the old template", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document local setup",
      endState: "The README explains local setup",
      steps: ["Edit README.md"],
      status: "ready_for_review",
    });
    await db.updateTask(task.id, {
      result: "README now explains local setup.",
      researchBrief: {
        summary: "Setup docs should stay short.",
        sources: [{ title: "README", url: "https://github.com/devjiwonchoi/busyboy-alpha" }],
        findings: ["The README is the setup entry point."],
        practices: ["Keep setup steps in the README."],
      },
    });

    const copy = await writeTaskRetro({
      userId: "tester",
      taskId: task.id,
      outcome: "merged",
    });
    expect(copy.wentWell).toContain("README now explains local setup.");
    expect(copy.rememberNext).toBe("Keep setup steps in the README.");
    expect(copy.wentWell).not.toContain("self-review and green CI");
  });

  it("lets the next research step retrieve a stored retro", async () => {
    const db = createScopedDb("tester");
    const finished = await db.insertTask({
      intention: "Document local setup",
      endState: "The README explains local setup",
      steps: ["Edit README.md"],
      status: "done",
    });
    await recordTaskRetro({
      userId: "tester",
      taskId: finished.id,
      projectId: finished.projectId,
      prUrl: null,
      prNumber: null,
      repoFullName: null,
      outcome: "merged",
      wentWell: "README now explains local setup.",
      rememberNext: "Keep setup steps in the README.",
    });

    const next = await db.insertTask({
      intention: "Update the setup checklist",
      endState: "Update the setup checklist",
      steps: ["Research related context"],
      status: "needs_you",
      projectId: finished.projectId,
    });
    const researched = await runTaskResearchAndPlan({
      userId: "tester",
      taskId: next.id,
      goal: "Update the setup checklist",
      memories: [],
      recentMessages: [],
    });
    expect(
      researched.brief.findings.some((finding) =>
        finding.includes("Keep setup steps in the README."),
      ),
    ).toBe(true);
  });
});
