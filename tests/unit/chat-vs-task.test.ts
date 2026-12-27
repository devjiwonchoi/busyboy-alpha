import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { containsHangul } from "@/lib/agent/language";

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

describe("chat versus task routing", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it.each(["안녕?", "하이", "뭐해?", "hi", "thanks"])(
    "treats %s as chat without creating a task or confirmation card",
    async (content) => {
      const { tasks, messages } = await route(content);
      expect(tasks).toHaveLength(0);
      expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
      const reply = messages.find((row) => row.role === "assistant");
      expect(reply?.kind).toBe("assistant");
      expect(reply?.content.trim().length).toBeGreaterThan(0);
      if (containsHangul(content)) {
        expect(containsHangul(reply?.content ?? "")).toBe(true);
      }
    },
  );

  it.each(["주말 여행 짐 리스트 만들어줘", "Draft a weekend packing list"])(
    "treats %s as a new task and writes a confirmation card",
    async (content) => {
      const { tasks, messages } = await route(content);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.status).toBe("pending_confirmation");
      expect(messages.some((row) => row.kind === "confirmation")).toBe(true);
      if (containsHangul(content)) {
        expect(tasks[0]?.endState.startsWith("It should")).toBe(false);
        expect(containsHangul(tasks[0]?.endState ?? "")).toBe(true);
      } else {
        expect(tasks[0]?.endState.startsWith("It should")).toBe(true);
      }
    },
  );
});
