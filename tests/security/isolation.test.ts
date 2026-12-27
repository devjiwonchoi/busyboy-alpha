import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { GET as getTasks } from "@/app/api/tasks/route";
import { authedRequest } from "../helpers";

describe("cross-user isolation", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("requires userId", () => {
    expect(() => createScopedDb("")).toThrow(/userId/);
  });

  it("never returns another user's tasks", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.insertTask({
      intention: "alice goal",
      endState: "It should finish alice goal",
      steps: ["do it"],
      priority: 1,
      status: "pending_confirmation",
    });
    await bob.insertTask({
      intention: "bob goal",
      endState: "It should finish bob goal",
      steps: ["do it"],
      priority: 1,
      status: "pending_confirmation",
    });

    const aliceTasks = await alice.listTasks();
    const bobTasks = await bob.listTasks();
    expect(aliceTasks).toHaveLength(1);
    expect(bobTasks).toHaveLength(1);
    expect(aliceTasks[0]?.intention).toBe("alice goal");
    expect(await alice.getTask(bobTasks[0]!.id)).toBeNull();

    const response = await getTasks(
      authedRequest("http://localhost/api/tasks", { userId: "alice" }),
    );
    const body = (await response.json()) as { tasks: { intention: string }[] };
    expect(body.tasks.map((task) => task.intention)).toEqual(["alice goal"]);
  });
});
