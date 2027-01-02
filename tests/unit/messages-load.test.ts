import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getMessages } from "@/app/api/messages/route";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { CHAT_PAGE_SIZE } from "@/lib/chat-history";
import { flushBackgroundWorkForTests } from "@/lib/schedule";
import { authedRequest } from "../helpers";

type QueryClient = {
  query: (...args: unknown[]) => Promise<unknown>;
};

async function wrapQueryCounter() {
  const db = await getDb();
  const client = (db as unknown as { $client: QueryClient }).$client;
  let queries = 0;
  const original = client.query.bind(client);
  client.query = async (...args: unknown[]) => {
    queries += 1;
    return original(...args);
  };
  return {
    get count() {
      return queries;
    },
    restore() {
      client.query = original;
    },
  };
}

async function seedTasksAndCards(count: number) {
  const db = createScopedDb("tester");
  for (let i = 0; i < count; i += 1) {
    const done = i % 2 === 1;
    const task = await db.insertTask({
      intention: `Task ${i}`,
      endState: `Done ${i}`,
      steps: ["Do it"],
      status: done ? "done" : "needs_you",
    });
    await db.insertMessage({
      role: "user",
      kind: "user",
      content: `Please do task ${i}`,
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: `Approve task ${i}?`,
      taskId: task.id,
      payload: {
        taskId: task.id,
        intention: task.intention,
        end_state: task.endState,
        steps: task.steps,
        status: task.status,
      },
    });
  }
}

describe("bounded GET /api/messages", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("keeps the initial load query count bounded with many tasks and cards", async () => {
    await seedTasksAndCards(40);
    await flushBackgroundWorkForTests();

    const counter = await wrapQueryCounter();
    const response = await getMessages(authedRequest("http://localhost/api/messages"));
    const queries = counter.count;
    counter.restore();

    expect(response.status).toBe(200);
    expect(response.headers.get("Server-Timing")).toMatch(/total;dur=/);
    expect(queries, `initial GET issued ${queries} queries`).toBeLessThanOrEqual(16);

    const body = (await response.json()) as {
      messages: Array<{
        kind: string;
        seq: number;
        payload?: { superseded?: boolean; status?: string } | null;
      }>;
      hasMore: boolean;
      latestSeq: number;
    };
    expect(body.messages.length).toBeGreaterThan(0);
    expect(body.latestSeq).toBeGreaterThan(0);
    const staleOpen = body.messages.filter(
      (row) =>
        row.kind === "confirmation" &&
        row.payload?.status === "done" &&
        row.payload?.superseded !== true,
    );
    expect(staleOpen).toHaveLength(0);
  });

  it("paginates older history with beforeSeq", async () => {
    const db = createScopedDb("tester");
    for (let i = 0; i < CHAT_PAGE_SIZE + 10; i += 1) {
      await db.insertMessage({
        role: i % 2 === 0 ? "user" : "assistant",
        kind: i % 2 === 0 ? "user" : "assistant",
        content: `History ${i}`,
      });
    }

    const first = await getMessages(authedRequest("http://localhost/api/messages"));
    const firstBody = (await first.json()) as {
      messages: Array<{ seq: number; content: string }>;
      hasMore: boolean;
      oldestSeq: number;
    };
    expect(firstBody.hasMore).toBe(true);
    expect(firstBody.messages.length).toBe(CHAT_PAGE_SIZE);
    expect(firstBody.messages[0]?.content).toBe("History 10");

    const older = await getMessages(
      authedRequest(`http://localhost/api/messages?beforeSeq=${firstBody.oldestSeq}`),
    );
    const olderBody = (await older.json()) as {
      messages: Array<{ content: string }>;
      hasMore: boolean;
    };
    expect(olderBody.hasMore).toBe(false);
    expect(olderBody.messages.map((row) => row.content)).toEqual(
      Array.from({ length: 10 }, (_, i) => `History ${i}`),
    );
  });
});
