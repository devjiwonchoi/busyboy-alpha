import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getMessages } from "@/app/api/messages/route";
import { CHAT_HISTORY_PAGE_SIZE } from "@/app/api/messages/route";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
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

async function seedHistory(count: number) {
  const db = createScopedDb("tester");
  for (let i = 0; i < count; i += 1) {
    const user = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `history question ${i}`,
    });
    await db.insertMessage({
      role: "assistant",
      kind: i % 11 === 0 ? "confirmation" : "assistant",
      content: `history reply ${i}`,
      payload:
        i % 11 === 0
          ? {
              inReplyTo: user.id,
              projectPlanId: `plan-${i}`,
              status: "needs_you",
            }
          : { inReplyTo: user.id },
    });
  }
}

describe("chat history load", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("returns the latest page and keeps query count bounded on a long history", async () => {
    await seedHistory(180);
    const db = createScopedDb("tester");
    const all = await db.listMainMessages();
    expect(all.length).toBeGreaterThan(CHAT_HISTORY_PAGE_SIZE);

    const counter = await wrapQueryCounter();
    const response = await getMessages(authedRequest("http://localhost/api/messages"));
    const queries = counter.count;
    counter.restore();

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      messages: Array<{ seq: number; content: string }>;
      latestSeq: number;
      hasMore?: boolean;
      oldestSeq?: number;
    };
    expect(payload.messages).toHaveLength(CHAT_HISTORY_PAGE_SIZE);
    expect(payload.hasMore).toBe(true);
    expect(payload.messages[0]?.seq).toBe(payload.oldestSeq);
    expect(payload.messages.at(-1)?.content).toBe("history reply 179");
    expect(payload.latestSeq).toBeGreaterThanOrEqual(payload.messages.at(-1)?.seq ?? 0);
    expect(queries).toBeLessThanOrEqual(12);
  });

  it("keeps the same query budget when history grows", async () => {
    await seedHistory(40);
    const small = await wrapQueryCounter();
    const smallRes = await getMessages(authedRequest("http://localhost/api/messages"));
    const smallQueries = small.count;
    small.restore();
    expect(smallRes.status).toBe(200);

    await resetDbForTests();
    await seedHistory(180);
    const large = await wrapQueryCounter();
    const largeRes = await getMessages(authedRequest("http://localhost/api/messages"));
    const largeQueries = large.count;
    large.restore();
    expect(largeRes.status).toBe(200);

    expect(largeQueries).toBeLessThanOrEqual(smallQueries + 2);
    expect(largeQueries).toBeLessThanOrEqual(12);
  });

  it("returns only the latest seq for a cursor read", async () => {
    await seedHistory(3);
    const response = await getMessages(
      authedRequest("http://localhost/api/messages?cursor=1"),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      messages: unknown[];
      latestSeq: number;
    };
    expect(payload.messages).toEqual([]);
    expect(payload.latestSeq).toBeGreaterThan(0);
  });

  it("loads an earlier page with beforeSeq", async () => {
    await seedHistory(80);
    const first = await getMessages(authedRequest("http://localhost/api/messages"));
    const latest = (await first.json()) as {
      messages: Array<{ seq: number }>;
      oldestSeq: number;
      hasMore: boolean;
    };
    expect(latest.hasMore).toBe(true);

    const earlier = await getMessages(
      authedRequest(`http://localhost/api/messages?beforeSeq=${latest.oldestSeq}`),
    );
    expect(earlier.status).toBe(200);
    const payload = (await earlier.json()) as {
      messages: Array<{ seq: number }>;
    };
    expect(payload.messages.length).toBeGreaterThan(0);
    expect(payload.messages.every((row) => row.seq < latest.oldestSeq)).toBe(true);
  });
});
