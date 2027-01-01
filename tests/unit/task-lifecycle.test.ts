import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { applyConfirmation, runMainRouter } from "@/lib/agent/main";
import { executeApprovedTask, UnapprovedTaskError } from "@/lib/agent/worker";
import { FORCE_SLOW_TASK_INTENTION } from "@/lib/agent/mock-provider";
import { updateTaskFields } from "@/lib/task-updates";
import { hashTaskFields } from "@/lib/agent/task-approval";
import { PATCH as patchTask } from "@/app/api/tasks/[id]/route";
import { authedRequest } from "../helpers";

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

describe("task lifecycle", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("assigns sequential ref numbers and matches #N in chat", async () => {
    const db = await send("Draft a weekend packing list");
    await send("Write a login implementation plan");
    const tasks = await db.listTasks();
    const packing = tasks.find((task) => /packing/i.test(task.intention));
    const login = tasks.find((task) => /login/i.test(task.intention));
    expect(packing?.refNumber).toBe(1);
    expect(login?.refNumber).toBe(2);

    await send(`also add OAuth notes to #${login?.refNumber}`);
    expect((await db.getTask(packing!.id))?.intention).toBe(packing?.intention);
    expect((await db.getTask(login!.id))?.intention).toContain("OAuth notes");
  });

  it("updates status and priority through the API and fans out dependent todos", async () => {
    const db = createScopedDb("tester");
    const parent = await db.insertTask({
      intention: "Parent launch checklist",
      endState: "It should finish the parent",
      steps: ["plan"],
      priority: "high",
      status: "needs_you",
    });
    const urgentChild = await db.insertTask({
      intention: "Urgent child follow-up",
      endState: "It should finish the urgent child",
      steps: ["do urgent"],
      priority: "urgent",
      status: "todo",
      parentTaskId: parent.id,
      approvedHash: hashTaskFields({
        intention: "Urgent child follow-up",
        endState: "It should finish the urgent child",
        steps: ["do urgent"],
      }),
    });
    const laterChild = await db.insertTask({
      intention: "Later child follow-up",
      endState: "It should finish the later child",
      steps: ["do later"],
      priority: "low",
      status: "todo",
      parentTaskId: parent.id,
      approvedHash: hashTaskFields({
        intention: "Later child follow-up",
        endState: "It should finish the later child",
        steps: ["do later"],
      }),
    });

    await expect(executeApprovedTask("tester", parent.id)).rejects.toBeInstanceOf(
      UnapprovedTaskError,
    );

    const priorityResponse = await patchTask(
      authedRequest(`http://localhost/api/tasks/${parent.id}`, {
        method: "PATCH",
        body: JSON.stringify({ priority: "urgent" }),
      }),
      { params: Promise.resolve({ id: parent.id }) },
    );
    expect(priorityResponse.status).toBe(200);
    expect((await db.getTask(parent.id))?.priority).toBe("urgent");

    const doneResponse = await patchTask(
      authedRequest(`http://localhost/api/tasks/${parent.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "done" }),
      }),
      { params: Promise.resolve({ id: parent.id }) },
    );
    expect(doneResponse.status).toBe(200);
    expect((await db.getTask(parent.id))?.status).toBe("done");
    expect((await db.getTask(urgentChild.id))?.status).toBe("done");
    expect((await db.getTask(laterChild.id))?.status).toBe("done");
    const events = await db.listTaskEvents(urgentChild.id);
    expect(events.some((row) => row.type === "unblocked")).toBe(true);
  });

  it("starts chat tasks without waiting for a confirmation card", async () => {
    const db = await send("Write a launch checklist");
    const task = (await db.listTasks())[0]!;
    expect(task.status).toBe("done");
  });

  it("makes approve idempotent so a second click cannot start a duplicate run", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a launch checklist",
      endState: "It should write a launch checklist",
      steps: ["draft"],
      status: "needs_you",
    });
    await applyConfirmation("tester", task.id, "approve");
    const afterFirst = await db.listMessages();
    const resultCount = afterFirst.filter((row) => row.kind === "result").length;
    await applyConfirmation("tester", task.id, "approve");
    const afterSecond = await db.listMessages();
    expect(afterSecond.filter((row) => row.kind === "result").length).toBe(resultCount);
    expect((await db.getTask(task.id))?.status).toBe("done");
  });

  it("keeps a held in-progress task held instead of bouncing it to Needs You", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: `Write a slow stop-race checklist ${FORCE_SLOW_TASK_INTENTION}`,
      endState: "It should stay held",
      steps: ["Align the end state", "Carry out the work", "Verify the result"],
      priority: "medium",
      status: "in_progress",
    });

    const run = executeApprovedTask("tester", task.id);
    await expect
      .poll(async () => {
        const events = await db.listTaskEvents(task.id);
        return events.some((row) => row.type === "started");
      })
      .toBe(true);
    await db.updateTask(task.id, { status: "todo", editRequested: false });
    await expect(run).resolves.toBeDefined();
    expect((await db.getTask(task.id))?.status).toBe("todo");
    const events = await db.listTaskEvents(task.id);
    expect(events.some((row) => row.type === "failed")).toBe(false);
    expect(events.some((row) => row.type === "completed")).toBe(false);
  }, 20_000);

  it("sorts fan-out children by priority", async () => {
    const db = createScopedDb("tester");
    const parent = await db.insertTask({
      intention: "Parent",
      endState: "It should finish parent",
      steps: ["plan"],
      priority: "medium",
      status: "todo",
    });
    await db.insertTask({
      intention: "Low child",
      endState: "It should finish low",
      steps: ["low"],
      priority: "low",
      status: "todo",
      parentTaskId: parent.id,
      approvedHash: hashTaskFields({
        intention: "Low child",
        endState: "It should finish low",
        steps: ["low"],
      }),
    });
    const urgent = await db.insertTask({
      intention: "Urgent child",
      endState: "It should finish urgent",
      steps: ["urgent"],
      priority: "urgent",
      status: "todo",
      parentTaskId: parent.id,
      approvedHash: hashTaskFields({
        intention: "Urgent child",
        endState: "It should finish urgent",
        steps: ["urgent"],
      }),
    });
    const children = await db.listChildTasks(parent.id);
    expect(children[0]?.id).toBe(urgent.id);
    await updateTaskFields("tester", parent.id, { status: "done" });
    expect((await db.getTask(urgent.id))?.status).toBe("done");
  });
});
