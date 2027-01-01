import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { setMainLoopDriverForTests } from "@/lib/agent/main-loop";
import { mockProvider } from "@/lib/agent/mock-provider";
import { vi } from "vitest";

async function insertUser(content: string) {
  const db = createScopedDb("tester");
  return db.insertMessage({
    role: "user",
    kind: "user",
    content,
  });
}

describe("overlapping plan turns", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setMainLoopDriverForTests(null);
    vi.restoreAllMocks();
  });

  it("creates one correctly matched task per overlapping user message", async () => {
    const research = await insertUser(
      "Research Tailwind CSS v4 migration notes __BUSYBOY_SLOW_PLAN__",
    );
    const first = runMainRouter("tester", research.id);
    const contributing = await insertUser("Write a CONTRIBUTING.md file");
    const second = runMainRouter("tester", contributing.id);
    await Promise.all([first, second]);

    const db = createScopedDb("tester");
    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(2);
    const researchTask = tasks.find((task) =>
      /tailwind/i.test(`${task.intention} ${task.typedRequest ?? ""}`),
    );
    const contributingTask = tasks.find((task) =>
      /contributing/i.test(`${task.intention} ${task.typedRequest ?? ""}`),
    );
    expect(researchTask?.typedRequest).toContain("Tailwind");
    expect(contributingTask?.typedRequest).toContain("CONTRIBUTING.md");
    expect(researchTask?.typedRequest).not.toContain("CONTRIBUTING.md");
    expect(contributingTask?.typedRequest).not.toContain("Tailwind");
    expect(researchTask?.intention).toMatch(/Tailwind/i);
    expect(contributingTask?.intention).toMatch(/CONTRIBUTING/i);
  });

  it("returns the existing task when start_task is called twice in one turn", async () => {
    setMainLoopDriverForTests(async ({ tools, message }) => {
      const start = tools.start_task as unknown as {
        execute?: (
          args: { goal: string },
          options: unknown,
        ) => Promise<{ taskId?: string; alreadyStarted?: boolean }>;
      };
      const first = await start.execute?.(
        { goal: message },
        { toolCallId: "1", messages: [] },
      );
      const second = await start.execute?.(
        { goal: message },
        { toolCallId: "2", messages: [] },
      );
      expect(second?.alreadyStarted).toBe(true);
      expect(second?.taskId).toBe(first?.taskId);
      return "Started the work.";
    });

    const message = await insertUser("Write a launch checklist");
    await runMainRouter("tester", message.id);
    const tasks = await createScopedDb("tester").listTasks();
    expect(tasks).toHaveLength(1);
    const events = await createScopedDb("tester").listTaskEvents(tasks[0]!.id);
    expect(
      events.some(
        (event) =>
          event.type === "created" &&
          event.payload &&
          typeof event.payload === "object" &&
          (event.payload as { originatingMessageId?: string }).originatingMessageId ===
            message.id,
      ),
    ).toBe(true);
  });

  it("decomposes from the tool goal and ignores other in-flight requests", async () => {
    const decompose = vi.spyOn(mockProvider, "decompose");
    const research = await insertUser("Research Tailwind CSS v4 migration notes");
    await runMainRouter("tester", research.id);
    const contributing = await insertUser("Write a CONTRIBUTING.md file");
    await runMainRouter("tester", contributing.id);
    const last = decompose.mock.calls.at(-1)?.[0];
    expect(last?.message).toBe("Write a CONTRIBUTING.md file");
    expect(last?.recentMessages).toEqual([]);
    const tasks = await createScopedDb("tester").listTasks();
    expect(tasks).toHaveLength(2);
    expect(
      tasks.some((task) => task.typedRequest === "Write a CONTRIBUTING.md file"),
    ).toBe(true);
  });
});
