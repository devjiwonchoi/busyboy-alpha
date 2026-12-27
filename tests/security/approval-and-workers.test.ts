import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { executeApprovedTask, UnapprovedTaskError } from "@/lib/agent/worker";
import { assertToolAllowed, WORKER_CAPS } from "@/lib/agent/caps";
import { runAllowedTool } from "@/lib/agent/tools";
import { PUT as executeRoute } from "@/app/api/tasks/[id]/confirm/route";
import { authedRequest } from "../helpers";
import { syncProjectMemoryAtStepBoundary, writeProjectFinding } from "@/lib/memory";

describe("approval gate and worker caps", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("rejects executing a task that is not approved", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "ship it",
      endState: "It should ship",
      steps: ["one"],
      priority: 1,
      status: "pending_confirmation",
    });
    await expect(executeApprovedTask("tester", task.id)).rejects.toBeInstanceOf(
      UnapprovedTaskError,
    );

    const response = await executeRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}/confirm`, { method: "PUT" }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(response.status).toBe(409);
  });

  it("enforces tool allowlist and budget constants", async () => {
    expect(WORKER_CAPS.maxSteps).toBeGreaterThan(0);
    expect(WORKER_CAPS.maxTokens).toBeGreaterThan(0);
    expect(WORKER_CAPS.maxDurationMs).toBeGreaterThan(0);
    expect(() => assertToolAllowed("shell")).toThrow(/not allowed/);
    const db = createScopedDb("tester");
    await expect(runAllowedTool(db, "rm_rf", { content: "nope" })).rejects.toThrow(
      /not allowed/,
    );
  });

  it("shares project memory between two concurrent tasks at step boundaries", async () => {
    const db = createScopedDb("tester");
    const project = await db.getOrCreateProject("shared");
    const first = await db.insertTask({
      projectId: project.id,
      intention: "task a",
      endState: "It should finish a",
      steps: ["discover", "finish"],
      priority: 1,
      status: "approved",
    });
    const second = await db.insertTask({
      projectId: project.id,
      intention: "task b",
      endState: "It should finish b",
      steps: ["wait", "use discovery"],
      priority: 1,
      status: "running",
    });

    await writeProjectFinding(db, project.id, "alpha discovered the API key location");
    const pulled = await syncProjectMemoryAtStepBoundary(db, second.id);
    expect(pulled.join(" ")).toContain("alpha discovered");

    await Promise.all([
      executeApprovedTask("tester", first.id),
      executeApprovedTask("tester", second.id),
    ]);

    const doneA = await db.getTask(first.id);
    const doneB = await db.getTask(second.id);
    expect(doneA?.status).toBe("completed");
    expect(doneB?.status).toBe("completed");
  });
});
