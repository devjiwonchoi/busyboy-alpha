import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";

describe("Main router", () => {
  beforeEach(async () => {
    await resetDbForTests();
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
    expect(tasks[0]?.status).toBe("pending_confirmation");
    expect(tasks[0]?.endState.startsWith("It should")).toBe(true);
    const messages = await db.listMessages();
    expect(messages.some((row) => row.kind === "confirmation")).toBe(true);
  });
});
