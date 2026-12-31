import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { containsHangul } from "@/lib/agent/language";
import { mockProvider } from "@/lib/agent/mock-provider";
import {
  isBareAcknowledgement,
  isGreetingOrPhatic,
} from "@/lib/agent/phatic";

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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["안녕?", "하이", "뭐해?", "hi", "thanks", "hello", "고마워"])(
    "treats %s as chat without creating a task or confirmation card",
    async (content) => {
      const { tasks, messages } = await route(content);
      expect(tasks).toHaveLength(0);
      expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
      const reply = messages.find(
        (row) => row.role === "assistant" && row.kind === "assistant",
      );
      expect(reply?.kind).toBe("assistant");
      expect(reply?.content.trim().length).toBeGreaterThan(0);
      if (containsHangul(content)) {
        expect(containsHangul(reply?.content ?? "")).toBe(true);
      }
    },
  );

  it.each(["안녕?", "하이", "hello", "고마워", "안녕하세요", "ㅎㅇ", "ㅋㅋ", "감사"])(
    "keeps %s as chat even if the model classifies it as a new task",
    async (content) => {
      vi.spyOn(mockProvider, "classify").mockResolvedValue({ kind: "new_task" });
      const { tasks, messages } = await route(content);
      expect(tasks).toHaveLength(0);
      expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
      const reply = messages.find(
        (row) => row.role === "assistant" && row.kind === "assistant",
      );
      expect(reply?.kind).toBe("assistant");
    },
  );

  it("returns markdown chat content for the markdown mock prompt", async () => {
    const { tasks, messages } = await route("__BUSYBOY_MARKDOWN_CHAT__");
    expect(tasks).toHaveLength(0);
    const reply = messages.find(
      (row) => row.role === "assistant" && row.kind === "assistant",
    );
    expect(reply?.kind).toBe("assistant");
    expect(reply?.content).toContain("**bold**");
    expect(reply?.content).toContain("`code`");
    expect(reply?.content).toContain("```ts");
    expect(reply?.content).toContain("<script>window.__busyboyXss = true</script>");
  });

  it("never turns a bare acknowledgement into a new task", async () => {
    vi.spyOn(mockProvider, "classify").mockResolvedValue({ kind: "new_task" });
    const { tasks, messages } = await route("응");
    expect(tasks).toHaveLength(0);
    expect(messages.some((row) => row.kind === "confirmation")).toBe(false);
  });

  it("matches only whole-message greetings and acknowledgements", () => {
    expect(isGreetingOrPhatic("안녕?")).toBe(true);
    expect(isGreetingOrPhatic("hello")).toBe(true);
    expect(isGreetingOrPhatic("hello reconnect 123")).toBe(false);
    expect(isBareAcknowledgement("네")).toBe(true);
    expect(isBareAcknowledgement("네 그 리스트 만들어줘")).toBe(false);
  });

  it.each(["주말 여행 짐 리스트 만들어줘", "Draft a weekend packing list"])(
    "treats %s as a new task and writes a confirmation card",
    async (content) => {
      const { tasks, messages } = await route(content);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.status).toBe("needs_you");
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
