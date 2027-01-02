import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { GET as getEvents } from "@/app/api/events/route";
import { GET as getMessages } from "@/app/api/messages/route";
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
    reset() {
      queries = 0;
    },
    restore() {
      client.query = original;
    },
  };
}

async function readSseChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
) {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = Math.max(1, deadline - Date.now());
    const chunk = await Promise.race([
      reader.read(),
      new Promise<{ done: true; value: undefined }>((resolve) =>
        setTimeout(() => resolve({ done: true, value: undefined }), remaining),
      ),
    ]);
    if (chunk.done || !chunk.value) break;
    text += decoder.decode(chunk.value, { stream: true });
    if (text.includes("\n\n")) break;
  }
  return text;
}

describe("SSE egress regressions", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not replay chat history when SSE starts from the latest seq", async () => {
    const db = createScopedDb("tester");
    await db.insertMessage({
      role: "user",
      kind: "user",
      content: "first historical message",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "second historical message",
    });

    const listed = await getMessages(authedRequest("http://localhost/api/messages"));
    expect(listed.status).toBe(200);
    const payload = (await listed.json()) as {
      messages: Array<{ seq: number; content: string }>;
      latestSeq: number;
    };
    expect(payload.messages).toHaveLength(2);
    expect(payload.latestSeq).toBeGreaterThan(0);

    const abort = new AbortController();
    const response = await getEvents(
      authedRequest(
        `http://localhost/api/events?lastEventId=${payload.latestSeq}`,
        { signal: abort.signal },
      ),
    );
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const text = await readSseChunk(reader, 250);
    abort.abort();
    await reader.cancel().catch(() => undefined);

    expect(text).not.toContain("first historical message");
    expect(text).not.toContain("second historical message");
    expect(text).not.toContain("event: message");
    expect(text).toContain(": connected");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    expect(response.headers.get("Cache-Control")).toContain("no-transform");
  });

  it("sends the heartbeat as a named event the client can observe", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const response = await getEvents(
      authedRequest("http://localhost/api/events?lastEventId=0", {
        signal: abort.signal,
      }),
    );
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const pump = (async () => {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value) text += decoder.decode(chunk.value, { stream: true });
      }
    })();

    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    abort.abort();
    await reader.cancel().catch(() => undefined);
    await pump.catch(() => undefined);

    expect(text).toContain("event: heartbeat");
    expect(text).not.toContain(": ping");
  });

  it("opens the SSE stream with an immediate comment before the first heartbeat", async () => {
    const db = createScopedDb("tester");
    const latestSeq = await db.maxUserStreamSeq();
    const abort = new AbortController();
    const started = Date.now();
    const response = await getEvents(
      authedRequest(`http://localhost/api/events?lastEventId=${latestSeq}`, {
        signal: abort.signal,
      }),
    );
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const deadline = Date.now() + 500;
    while (Date.now() < deadline && text.length <= 1024) {
      const remaining = Math.max(1, deadline - Date.now());
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), remaining),
        ),
      ]);
      if (chunk.done || !chunk.value) break;
      text += decoder.decode(chunk.value, { stream: true });
    }
    abort.abort();
    await reader.cancel().catch(() => undefined);

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(text).toContain(": connected");
    expect(text.length).toBeGreaterThan(1024);
  });

  it("closes the SSE stream before the 300s function timeout", async () => {
    const { SSE_CLOSE_BEFORE_MS } = await import("@/lib/sse-poll");
    vi.useFakeTimers();
    const abort = new AbortController();
    const response = await getEvents(
      authedRequest("http://localhost/api/events?lastEventId=0", {
        signal: abort.signal,
      }),
    );
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const pump = (async () => {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value) text += decoder.decode(chunk.value, { stream: true });
      }
    })();

    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(SSE_CLOSE_BEFORE_MS);
    await Promise.resolve();
    abort.abort();
    await reader.cancel().catch(() => undefined);
    await pump.catch(() => undefined);

    expect(text).toContain(": reconnect");
  });

  it("delivers a stored reply on the open SSE stream within one poll interval", async () => {
    const db = createScopedDb("tester");
    const latestSeq = await db.maxUserStreamSeq();
    const abort = new AbortController();
    const response = await getEvents(
      authedRequest(`http://localhost/api/events?lastEventId=${latestSeq}`, {
        signal: abort.signal,
      }),
    );
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const readUntil = async (needle: string, timeoutMs: number) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline && !text.includes(needle)) {
        const remaining = Math.max(1, deadline - Date.now());
        const chunk = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((resolve) =>
            setTimeout(() => resolve({ done: true, value: undefined }), remaining),
          ),
        ]);
        if (chunk.done || !chunk.value) break;
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text.includes(needle);
    };

    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: "BusyBoy's shared credit is unavailable right now",
      payload: { gatewayInsufficientFunds: true, statusCode: 402 },
    });
    const delivered = await readUntil("gatewayInsufficientFunds", 2_500);
    abort.abort();
    await reader.cancel().catch(() => undefined);

    expect(delivered).toBe(true);
    expect(text).toContain("BusyBoy's shared credit is unavailable right now");
  });

  it("returns a stored gateway error on the incremental chat load path", async () => {
    const db = createScopedDb("tester");
    const userMessage = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "hello",
    });
    const listed = await getMessages(authedRequest("http://localhost/api/messages"));
    const before = (await listed.json()) as { latestSeq: number };
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: "BusyBoy's shared credit is unavailable right now",
      payload: {
        inReplyTo: userMessage.id,
        gatewayInsufficientFunds: true,
        statusCode: 402,
      },
    });

    const incremental = await getMessages(
      authedRequest(`http://localhost/api/messages?afterSeq=${before.latestSeq}`),
    );
    expect(incremental.status).toBe(200);
    const payload = (await incremental.json()) as {
      messages: Array<{ kind: string; content: string; seq: number }>;
      latestSeq: number;
    };
    expect(payload.messages.some((row) => row.kind === "error")).toBe(true);
    expect(payload.latestSeq).toBeGreaterThanOrEqual(
      payload.messages.at(-1)?.seq ?? 0,
    );
    expect(payload.messages.every((row) => row.seq <= payload.latestSeq)).toBe(
      true,
    );
  });

  it("keeps idle SSE query count low across a simulated 60s", async () => {
    const db = createScopedDb("tester");
    for (let i = 0; i < 12; i += 1) {
      await db.insertMessage({
        role: i % 2 === 0 ? "user" : "assistant",
        kind: i % 2 === 0 ? "user" : "assistant",
        content: `idle history ${i} ${"x".repeat(120)}`,
      });
    }
    const latestSeq = await db.maxUserStreamSeq();
    const counter = await wrapQueryCounter();

    vi.useFakeTimers();
    const abort = new AbortController();
    const response = await getEvents(
      authedRequest(`http://localhost/api/events?lastEventId=${latestSeq}`, {
        signal: abort.signal,
      }),
    );
    const reader = response.body!.getReader();
    const pump = reader.read().catch(() => undefined);

    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    // Enter idle backoff first so the 60s window matches a left-open tab.
    await vi.advanceTimersByTimeAsync(30_000);
    counter.reset();
    await vi.advanceTimersByTimeAsync(60_000);
    const idleQueries = counter.count;

    abort.abort();
    await reader.cancel().catch(() => undefined);
    await pump;
    counter.restore();

    expect(idleQueries).toBeLessThanOrEqual(8);
  });
});
