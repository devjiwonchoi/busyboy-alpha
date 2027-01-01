import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import {
  setMainLoopDriverForTests,
} from "@/lib/agent/main-loop";
import { MAIN_TOOL_NAMES } from "@/lib/agent/main-tools";
import { assembleMainSystemPrompt } from "@/lib/agent/harness-prompt";
import { readFileSync } from "node:fs";
import path from "node:path";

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

describe("main harness tool loop", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setMainLoopDriverForTests(null);
  });

  it("exposes the model-chosen tool list", () => {
    expect(MAIN_TOOL_NAMES).toEqual(
      expect.arrayContaining([
        "web_search",
        "read_web_page",
        "list_repo_tree",
        "read_repo_file",
        "search_repo_code",
        "start_project",
        "start_task",
        "handoff_to_project",
        "task_status",
        "read_memory",
        "write_memory",
        "read_agent_thread",
        "connectors_status",
        "merge_to_main",
        "delete_memory",
      ]),
    );
  });

  it("lets a scripted model search even when the message has no search keywords", async () => {
    setMainLoopDriverForTests(async ({ tools, message }) => {
      expect(message).toBe("hello there");
      const search = tools.web_search as unknown as {
        execute?: (args: { query: string }, options: unknown) => Promise<unknown>;
      };
      const result = (await search.execute?.(
        { query: "hello there" },
        { toolCallId: "1", messages: [] },
      )) as { results?: Array<{ url: string }> };
      return `Found ${result.results?.[0]?.url ?? "nothing"}`;
    });

    const db = await send("hello there");
    const reply = (await db.listMessages()).filter((row) => row.kind === "assistant").at(-1);
    expect(reply?.content).toContain("https://nextjs.org/docs");
    const sources = (reply?.payload?.sources ?? []) as Array<{ title: string; url: string }>;
    expect(sources[0]?.url).toBe("https://nextjs.org/docs");
    expect(sources[0]?.title).toBeTruthy();
  });

  it("injects memories and methodology into the system prompt", () => {
    const prompt = assembleMainSystemPrompt({
      globalMemories: ["Ask before merging."],
      projectMemories: ["Ship the plugin."],
      agentNotes: ["Plugin: active"],
      clock: "Current date and time: 2027-01-01 10:35:00 GMT+9 (Asia/Seoul).",
    });
    expect(prompt).toContain("You make every decision");
    expect(prompt).toContain("2027-01-01");
    expect(prompt).toContain("Asia/Seoul");
    expect(prompt).toContain("Ask before merging.");
    expect(prompt).toContain("Ship the plugin.");
    expect(prompt).toContain("Never deny a capability you have tools for");
  });

  it("keeps Main free of regex intent routers", () => {
    const main = readFileSync(path.resolve("src/lib/agent/main.ts"), "utf8");
    expect(main).not.toMatch(/needsWebSearch|isHandoffMessage|isProjectStartMessage|isGreetingOrPhatic|provider\.classify|mentionsConnector|mentionsRepoRead/);
  });

  it("holds a slow in-progress task from a later chat message", async () => {
    const db = createScopedDb("tester");
    const stamp = Date.now();
    const start = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `Draft a weekend packing list dark${stamp} __BUSYBOY_SLOW_TASK__`,
    });
    const started = runMainRouter("tester", start.id);
    await expect
      .poll(async () => {
        const tasks = await db.listTasks();
        return tasks.find((task) => task.intention.includes(`dark${stamp}`))?.status ?? "";
      })
      .toBe("in_progress");
    const hold = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `hold the dark${stamp} packing`,
    });
    await runMainRouter("tester", hold.id);
    const held = (await db.listTasks()).find((task) =>
      task.intention.includes(`dark${stamp}`),
    );
    expect(held?.status).toBe("todo");
    const events = held ? await db.listTaskEvents(held.id) : [];
    expect(events.some((event) => event.type === "held")).toBe(true);
    await started;
    const after = (await db.listTasks()).find((task) =>
      task.intention.includes(`dark${stamp}`),
    );
    expect(after?.status).toBe("todo");
  });

  it("queues merge until the user approves the irreversible card", async () => {
    setMainLoopDriverForTests(async ({ tools }) => {
      const merge = tools.merge_to_main as unknown as {
        execute?: (args: { prUrl: string }, options: unknown) => Promise<unknown>;
      };
      await merge.execute?.(
        { prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/22" },
        { toolCallId: "1", messages: [] },
      );
      return "I asked you to approve the merge.";
    });
    const db = await send("please merge");
    const card = (await db.listMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.irreversibleAction === "merge_to_main",
    );
    expect(card).toBeTruthy();
    expect(card?.payload?.decision).toBeUndefined();
    expect(
      (await db.listMessages()).some((row) => row.content.startsWith("Needs You:")),
    ).toBe(false);
  });
});
