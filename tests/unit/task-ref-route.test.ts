import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getTask } from "@/app/api/tasks/[id]/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { authedRequest } from "../helpers";

describe("task detail lookup", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("loads a task by ref number for /tasks/N", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Open by ref",
      endState: "Detail loads from the ref route",
      steps: ["Open"],
      priority: "medium",
      status: "needs_you",
    });

    const response = await getTask(
      authedRequest(`http://localhost/api/tasks/${task.refNumber}`),
      { params: Promise.resolve({ id: String(task.refNumber) }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const body = (await response.json()) as { task: { id: string } };
    expect(body.task.id).toBe(task.id);
  });

  it("does not leak another user's task by ref number", async () => {
    const alice = createScopedDb("alice");
    const task = await alice.insertTask({
      intention: "Alice private",
      endState: "Hidden",
      steps: ["Keep"],
      priority: "medium",
      status: "needs_you",
    });

    const response = await getTask(
      authedRequest(`http://localhost/api/tasks/${task.refNumber}`, {
        userId: "bob",
      }),
      { params: Promise.resolve({ id: String(task.refNumber) }) },
    );
    expect(response.status).toBe(404);
  });
});
