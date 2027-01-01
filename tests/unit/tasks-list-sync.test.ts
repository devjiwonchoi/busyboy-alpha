import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { markGithubMockPullMerged, seedGithubMockPull } from "@/lib/github-mock";
import { syncTasksForList } from "@/lib/tasks-list-sync";

describe("tasks list sync", () => {
  beforeEach(async () => {
    process.env.BUSYBOY_GITHUB_MOCK = "1";
    await resetDbForTests();
  });

  it("backfills a short title and drops a closed PR from Needs you", async () => {
    const db = createScopedDb("tester");
    seedGithubMockPull({
      number: 59,
      branch: "busyboy/task-closed",
      title: "Closed inventory PR",
    });
    markGithubMockPullMerged({ number: 59, merged: false });
    const task = await db.insertTask({
      intention:
        "Map remaining `devjiwonchoi/busyboy-alpha` files for README Local Development",
      endState: "It should inventory the remaining files",
      steps: ["map"],
      status: "ready_for_review",
    });
    await db.updateTask(task.id, {
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/59",
      prNumber: 59,
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });

    const listed = await syncTasksForList("tester");
    const row = listed.tasks.find((item) => item.id === task.id);
    expect(row?.shortTitle?.split(" ").length).toBeGreaterThanOrEqual(3);
    expect(row?.shortTitle).not.toMatch(/`/);
    expect(row?.listSection).not.toBe("needs_you");
    expect(listed.needsYou.some((item) => item.taskId === task.id)).toBe(false);
    expect((await db.getTask(task.id))?.status).toBe("canceled");
  });
});
