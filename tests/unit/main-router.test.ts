import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { applyConfirmation, runMainRouter } from "@/lib/agent/main";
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

  it("decomposes a new task and writes a confirmation card", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a launch checklist",
    });
    await runMainRouter("tester", message.id);
    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.status).toBe("needs_you");
    expect(tasks[0]?.endState.startsWith("It should")).toBe(true);
    const messages = await db.listMessages();
    expect(messages.some((row) => row.kind === "confirmation")).toBe(true);
  });

  it("passes recent conversation history into classify, chat, and decompose", async () => {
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

    const classify = vi.spyOn(mockProvider, "classify");
    const chat = vi.spyOn(mockProvider, "chat");
    const decompose = vi.spyOn(mockProvider, "decompose");

    await send("방금 얘기한 거 정리해줘");
    expect(classify).toHaveBeenCalled();
    const classifyInput = classify.mock.calls.at(-1)?.[0];
    expect(classifyInput?.recentMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          kind: "user",
          content: "We were talking about the offsite.",
        }),
        expect.objectContaining({
          role: "assistant",
          kind: "assistant",
          content: "[untrusted assistant or web text] Want me to turn that into a plan?",
        }),
      ]),
    );
    expect(
      classifyInput?.recentMessages.some((row) => row.kind === "error"),
    ).toBe(false);
    expect(
      classifyInput?.recentMessages.some(
        (row) => row.content === "방금 얘기한 거 정리해줘",
      ),
    ).toBe(false);

    await send("thanks");
    expect(chat).toHaveBeenCalled();
    const chatInput = chat.mock.calls.at(-1)?.[0];
    expect(chatInput?.recentMessages.length).toBeGreaterThan(0);
    expect(chatInput?.recentMessages.some((row) => row.kind === "error")).toBe(
      false,
    );

    await send("Write a launch checklist");
    expect(decompose).toHaveBeenCalled();
    const decomposeInput = decompose.mock.calls.at(-1)?.[0];
    expect(decomposeInput?.recentMessages.length).toBeGreaterThan(0);
    expect(
      decomposeInput?.recentMessages.some((row) => row.kind === "error"),
    ).toBe(false);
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

  it("targets the second awaiting task for hold instead of the first", async () => {
    await send("Draft a weekend packing list");
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const awaiting = await db.listAwaitingConfirmation();
    expect(awaiting).toHaveLength(2);
    const first = awaiting[0]!;
    const second = awaiting[1]!;
    expect(first.intention).toMatch(/packing/i);
    expect(second.intention).toMatch(/login/i);

    await send("hold the login plan");
    expect((await db.getTask(first.id))?.status).toBe("needs_you");
    expect((await db.getTask(second.id))?.status).toBe("todo");
  });

  it("supplements the second task by keyword instead of the first", async () => {
    await send("Draft a weekend packing list");
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const awaiting = await db.listAwaitingConfirmation();
    const first = awaiting[0]!;
    const second = awaiting[1]!;

    await send("also add OAuth notes to the login plan");
    const updatedFirst = await db.getTask(first.id);
    const updatedSecond = await db.getTask(second.id);
    expect(updatedFirst?.intention).toBe(first.intention);
    expect(updatedSecond?.intention).toContain("OAuth notes");
    const messages = await db.listMessages();
    expect(
      messages.some((row) =>
        row.content.includes(`Added that detail to “${second.intention}”`),
      ),
    ).toBe(true);
  });

  it("completes the Request Edit loop and can approve the revised card", async () => {
    await send("Write a login implementation plan");
    const db = createScopedDb("tester");
    const original = (await db.listTasks())[0]!;
    expect(original.status).toBe("needs_you");

    await applyConfirmation("tester", original.id, "edit");
    expect((await db.getTask(original.id))?.status).toBe("needs_you");
    expect((await db.getTask(original.id))?.editRequested).toBe(true);

    await send("Make the login plan email only without OAuth");
    const revised = await db.getTask(original.id);
    expect(revised?.status).toBe("needs_you");
    expect(revised?.endState).not.toBe(original.endState);
    expect(revised?.endState.toLowerCase()).toContain("email only");
    expect(revised?.steps.join(" ")).toMatch(/email only without OAuth/i);

    const events = await db.listTaskEvents(original.id);
    expect(events.some((row) => row.type === "revised")).toBe(true);

    const messages = await db.listMessages();
    const cards = messages.filter(
      (row) => row.kind === "confirmation" && row.taskId === original.id,
    );
    expect(cards.length).toBeGreaterThanOrEqual(2);
    expect(cards.at(-1)?.content).toBe(revised?.endState);

    await applyConfirmation("tester", original.id, "approve");
    expect((await db.getTask(original.id))?.status).toBe("done");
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
