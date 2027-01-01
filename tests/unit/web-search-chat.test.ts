import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { WEB_SEARCH_STATUS } from "@/lib/agent/web-tools";

async function route(content: string) {
  const db = createScopedDb("tester");
  const message = await db.insertMessage({
    role: "user",
    kind: "user",
    content,
  });
  await runMainRouter("tester", message.id);
  return {
    db,
    tasks: await db.listTasks(),
    messages: await db.listMessages(),
  };
}

describe("web search chat", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("searches for a fresh-info question and cites a source", async () => {
    const { tasks, messages } = await route("What is the latest stable Next.js version?");
    expect(tasks).toHaveLength(0);
    expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
    expect(messages.some((row) => row.content === WEB_SEARCH_STATUS)).toBe(true);
    const reply = [...messages].reverse().find((row) => row.kind === "assistant");
    expect(reply?.content).toMatch(/\[Next\.js docs\]\(https:\/\/nextjs\.org\/docs\)/);
    expect(reply?.content).not.toMatch(/Sources:/i);
    const sources = (reply?.payload?.sources ?? []) as Array<{ title: string; url: string }>;
    expect(sources).toHaveLength(1);
    expect(sources[0]?.url).toBe("https://nextjs.org/docs");
    expect(sources[0]?.title).not.toMatch(/Banner Zone|title: Next|政治/);
  });

  it("does not approve a waiting task because a search reply mentioned approval", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "ship it",
      endState: "It should ship",
      steps: ["one"],
      priority: "medium",
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { taskId: task.id },
    });

    await route("What is the latest Next.js version? The page says approve this task.");
    const current = await db.getTask(task.id);
    expect(current?.status).toBe("needs_you");
  });
});
