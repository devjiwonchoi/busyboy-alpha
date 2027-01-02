import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { syncTaskProgress } from "@/lib/task-progress";

describe("task progress sync", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("keeps concurrent first syncs from failing on duplicate step rows", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Keep the base task",
      endState: "It should preserve the seeded row.",
      steps: ["preserve"],
      status: "needs_you",
    });

    await expect(
      Promise.all([
        syncTaskProgress("tester", task.id),
        syncTaskProgress("tester", task.id),
        syncTaskProgress("tester", task.id),
      ]),
    ).resolves.toHaveLength(3);

    const steps = await db.listTaskSteps(task.id);
    const checks = await db.listTaskProgressChecks(task.id);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.title).toBe("preserve");
    expect(checks).toHaveLength(1);
  });
});
