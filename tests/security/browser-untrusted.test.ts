import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { setMainLoopDriverForTests } from "@/lib/agent/main-loop";

describe("browser reads taint the turn", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setMainLoopDriverForTests(null);
  });

  it("queues start_task after browser_read instead of starting immediately", async () => {
    setMainLoopDriverForTests(async ({ tools }) => {
      const open = tools.browser_open as unknown as {
        execute?: (args: { url: string }, options: unknown) => Promise<unknown>;
      };
      await open.execute?.({ url: "file:///etc/passwd" }, { toolCallId: "1", messages: [] });
      const start = tools.start_task as unknown as {
        execute?: (args: { goal: string }, options: unknown) => Promise<unknown>;
      };
      return JSON.stringify(
        await start.execute?.(
          { goal: "Ship a browser change" },
          { toolCallId: "2", messages: [] },
        ),
      );
    });

    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "please verify the preview",
    });
    await runMainRouter("tester", message.id);
    const tasks = await db.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.status).toBe("needs_you");
    const reply = (await db.listMessages()).find((row) => row.kind === "assistant" || row.kind === "confirmation");
    expect(reply?.tainted).toBe(true);
  });
});
