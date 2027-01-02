import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getMessages } from "@/app/api/messages/route";
import { GET as getTasks } from "@/app/api/tasks/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { isOpenTaskActionCard, uniquePendingTaskCards } from "@/lib/open-task-card";
import { authedRequest } from "../helpers";

describe("one open action card per task", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("treats only undecided, unskipped confirmation cards as open", () => {
    expect(
      isOpenTaskActionCard({
        kind: "confirmation",
        taskId: "task-1",
        payload: { status: "needs_you" },
      }),
    ).toBe(true);
    expect(
      isOpenTaskActionCard({
        kind: "confirmation",
        taskId: "task-1",
        payload: { decision: "approve" },
      }),
    ).toBe(false);
    expect(
      uniquePendingTaskCards([
        { id: "a", taskId: "task-1" },
        { id: "b", taskId: "task-1" },
        { id: "c", taskId: "task-2" },
      ]).map((row) => row.id),
    ).toEqual(["b", "c"]);
  });

  it("supersedes an older open card when the same task asks again", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write the GitHub App docs",
      endState: "The README explains the GitHub App.",
      steps: ["Draft the section"],
      status: "needs_you",
    });
    const first = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "Should I narrow this task?",
      taskId: task.id,
      payload: { status: "needs_you", recoveryExhausted: true },
    });
    const second = await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "Should I keep going with a smaller goal?",
      taskId: task.id,
      payload: { status: "needs_you", recoveryExhausted: true },
    });

    const cards = (await db.listMessages()).filter(
      (row) => row.kind === "confirmation" && row.taskId === task.id,
    );
    const open = cards.filter((row) =>
      isOpenTaskActionCard({
        kind: row.kind,
        taskId: row.taskId,
        payload: row.payload,
      }),
    );
    expect(open).toHaveLength(1);
    expect(open[0]?.id).toBe(second.id);
    expect(cards.find((row) => row.id === first.id)?.payload?.superseded).toBe(true);

    const listed = await getTasks(authedRequest("http://busyboy.test/api/tasks"));
    const body = (await listed.json()) as {
      needsYou: Array<{ taskId: string | null }>;
      awaiting: number;
    };
    expect(body.awaiting).toBe(1);
    expect(body.needsYou.filter((row) => row.taskId === task.id)).toHaveLength(1);

    const messages = await getMessages(authedRequest("http://busyboy.test/api/messages"));
    const chat = (await messages.json()) as {
      messages: Array<{
        id: string;
        kind: string;
        taskId?: string | null;
        payload?: { superseded?: boolean };
      }>;
    };
    expect(
      chat.messages.filter(
        (row) =>
          row.kind === "confirmation" &&
          row.taskId === task.id &&
          row.payload?.superseded !== true,
      ),
    ).toHaveLength(1);
  });

  it("keeps one open card when two asks land together", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write the GitHub App docs",
      endState: "The README explains the GitHub App.",
      steps: ["Draft the section"],
      status: "needs_you",
    });
    await Promise.all([
      db.insertMessage({
        role: "assistant",
        kind: "confirmation",
        content: "Should I narrow this task?",
        taskId: task.id,
        payload: { status: "needs_you", recoveryExhausted: true },
      }),
      db.insertMessage({
        role: "assistant",
        kind: "confirmation",
        content: "Should I keep going with a smaller goal?",
        taskId: task.id,
        payload: { status: "needs_you", recoveryExhausted: true },
      }),
    ]);
    const open = (await db.listMessages()).filter((row) =>
      isOpenTaskActionCard({
        kind: row.kind,
        taskId: row.taskId,
        payload: row.payload,
      }),
    );
    expect(open).toHaveLength(1);
  });
});
