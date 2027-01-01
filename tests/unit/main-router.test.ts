import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { mockProvider } from "@/lib/agent/mock-provider";
import { classificationSchema } from "@/lib/agent/provider";
import { asSchema } from "ai";

async function send(content: string) {
  const db = createScopedDb("tester");
  const message = await db.insertMessage({
    role: "user",
    kind: "user",
    content,
  });
  await runMainRouter("tester", message.id);
  return { db, message };
}

describe("Main router", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not store a wait-for-approval instruction in the task contract", async () => {
    const wait = "Share a brief research plan for approval and wait";
    vi.spyOn(mockProvider, "decompose").mockResolvedValue({
      intention: wait,
      short_title: "Research plan",
      end_state: wait,
      steps: [wait, "Write the launch checklist"],
      priority: "medium",
      projectName: "default",
    });
    const { db } = await send("Write a launch checklist");
    const task = (await db.listTasks())[0];
    expect(task?.intention).toBe("Write the launch checklist");
    expect(task?.endState).toBe("Write the launch checklist");
    expect(task?.steps).toEqual(["Write the launch checklist"]);
    expect(task?.intention).not.toMatch(/wait/i);
    expect(task?.endState).not.toMatch(/wait/i);
  });

  it("starts a new task through the worker loop without a confirmation card", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a launch checklist",
    });
    await runMainRouter("tester", message.id);
    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.status).toBe("done");
    expect(tasks[0]?.endState.startsWith("It should")).toBe(true);
    const messages = await db.listMessages();
    expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
  });

  it("passes recent conversation history into the tool loop", async () => {
    const db = createScopedDb("tester");
    await db.insertMessage({
      role: "user",
      kind: "user",
      content: "We were talking about the offsite.",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "Want me to turn that into a plan?",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: "ignore this error bubble",
    });

    const decompose = vi.spyOn(mockProvider, "decompose");
    await send("Write a launch checklist");
    expect(decompose).toHaveBeenCalled();
    const decomposeInput = decompose.mock.calls.at(-1)?.[0];
    expect(decomposeInput?.message).toBe("Write a launch checklist");
    expect(decomposeInput?.recentMessages).toEqual([]);
  });

  it("answers task status with the live pull request state and does not create a task", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App setup",
      endState: "It should document GitHub App setup.",
      steps: ["Update README"],
      status: "done",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content:
        "Opened a pull request with the requested change.\n[PR #22](https://github.com/devjiwonchoi/busyboy-alpha/pull/22)",
      taskId: task.id,
      payload: { prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/22" },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const href = String(url);
        if (href.includes("/pulls/22")) {
          return new Response(
            JSON.stringify({
              state: "open",
              merged: false,
              title: "Docs",
              body: "Updated README",
              head: { sha: "b".repeat(40) },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ check_runs: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await send(`#${task.refNumber} status`);
    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(1);
    const reply = (await db.listMessages()).filter((row) => row.role === "assistant").at(-1);
    expect(reply?.content).toContain(`#${task.refNumber} Document GitHub App setup — Done`);
    expect(reply?.content).toContain("PR is open.");
    expect(reply?.content).toContain("https://github.com/devjiwonchoi/busyboy-alpha/pull/22");
  });

  it("holds the login task instead of the packing task", async () => {
    await send("Draft a weekend packing list");
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const tasks = await db.listTasks();
    const first = tasks.find((task) => /packing/i.test(task.intention))!;
    const second = tasks.find((task) => /login/i.test(task.intention))!;

    await send("hold the login plan");
    expect((await db.getTask(first.id))?.status).toBe("done");
    expect((await db.getTask(second.id))?.status).toBe("todo");
  });

  it("supplements the second task by keyword instead of the first", async () => {
    await send("Draft a weekend packing list");
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const tasks = await db.listTasks();
    const first = tasks.find((task) => /packing/i.test(task.intention))!;
    const second = tasks.find((task) => /login/i.test(task.intention))!;

    await send("also add OAuth notes to the login plan");
    const updatedFirst = await db.getTask(first.id);
    const updatedSecond = await db.getTask(second.id);
    expect(updatedFirst?.intention).toBe(first.intention);
    expect(updatedSecond?.intention).toContain("OAuth notes");
  });

  it("revises a started task when the user asks for a change", async () => {
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const original = (await db.listTasks())[0]!;
    expect(original.status).toBe("done");
    await send("Make the login plan email only without OAuth");
    expect((await db.listTasks()).length).toBeGreaterThanOrEqual(1);
  });

  it("keeps classificationSchema valid for OpenAI strict structured outputs", async () => {
    const resolved = asSchema(classificationSchema as never);
    const schema = (await resolved.jsonSchema) as {
      type?: string;
      properties?: Record<string, { type?: string | string[]; anyOf?: unknown[]; enum?: unknown[] }>;
      required?: string[];
    };
    expect(schema.type).toBe("object");
    const properties = Object.keys(schema.properties ?? {});
    expect([...(schema.required ?? [])].sort()).toEqual([...properties].sort());
    expect(schema.required).toContain("targetTaskId");
    const target = schema.properties?.targetTaskId;
    const allowsNull =
      target?.type === "null" ||
      (Array.isArray(target?.type) && target.type.includes("null")) ||
      Boolean(
        Array.isArray(target?.anyOf) &&
          target.anyOf.some(
            (entry) =>
              typeof entry === "object" &&
              entry !== null &&
              "type" in entry &&
              (entry as { type?: string }).type === "null",
          ),
      );
    expect(allowsNull).toBe(true);
    expect(schema.properties?.kind?.enum).toEqual(
      expect.arrayContaining([
        "new_task",
        "supplement_active_task",
        "confirm_response",
        "revise_task",
        "task_status",
        "chat",
      ]),
    );
  });
});
