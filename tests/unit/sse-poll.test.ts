import { describe, expect, it } from "vitest";
import {
  SSE_ACTIVE_POLL_MS,
  SSE_CLOSE_BEFORE_MS,
  SSE_IDLE_AFTER_MS,
  SSE_IDLE_POLL_MS,
  CLIENT_OPEN_TURN_POLL_MS,
  CLIENT_SSE_STALE_MS,
  SSE_MAX_DURATION_S,
  SSE_PADDING_BYTES,
  clientOpenTurnNeedsCatchUp,
  clientSseIsStale,
  clientSseNeedsFallback,
  messagesThroughSeq,
  ssePaddingComment,
  ssePollDelayMs,
  sseStartSeq,
} from "@/lib/sse-poll";

describe("sse poll helpers", () => {
  it("polls every 2s while active and every 10s after 30s idle", () => {
    expect(ssePollDelayMs(0)).toBe(SSE_ACTIVE_POLL_MS);
    expect(ssePollDelayMs(SSE_IDLE_AFTER_MS - 1)).toBe(SSE_ACTIVE_POLL_MS);
    expect(ssePollDelayMs(SSE_IDLE_AFTER_MS)).toBe(SSE_IDLE_POLL_MS);
  });

  it("starts SSE from the latest loaded seq, never from a missing floor of history", () => {
    expect(sseStartSeq({ latestSeq: 42, messages: [{ seq: 40 }] })).toBe(42);
    expect(sseStartSeq({ messages: [{ seq: 7 }, { seq: 3 }] })).toBe(7);
    expect(sseStartSeq({ latestSeq: 0, messages: [] })).toBe(0);
  });

  it("falls back only when the client stream is not open", () => {
    expect(clientSseNeedsFallback(1)).toBe(false);
    expect(clientSseNeedsFallback(0)).toBe(true);
    expect(clientSseNeedsFallback(2)).toBe(true);
    expect(clientSseNeedsFallback(null)).toBe(true);
  });

  it("keeps a 5s open-turn catch-up even while SSE is healthy", () => {
    expect(CLIENT_OPEN_TURN_POLL_MS).toBe(5_000);
    expect(clientOpenTurnNeedsCatchUp(1, true)).toBe(true);
    expect(clientOpenTurnNeedsCatchUp(0, true)).toBe(true);
    expect(clientOpenTurnNeedsCatchUp(1, false)).toBe(false);
  });

  it("treats an OPEN stream as stale after 40s without an event", () => {
    expect(CLIENT_SSE_STALE_MS).toBe(40_000);
    expect(clientSseIsStale(1_000, 40_999)).toBe(false);
    expect(clientSseIsStale(1_000, 41_000)).toBe(true);
  });

  it("closes SSE before the 300s function timeout and pads the first flush", () => {
    expect(SSE_CLOSE_BEFORE_MS).toBeLessThan(SSE_MAX_DURATION_S * 1000);
    expect(ssePaddingComment().length).toBeGreaterThan(1024);
    expect(ssePaddingComment()).toContain(": ");
    expect(SSE_PADDING_BYTES).toBeGreaterThanOrEqual(2048);
  });

  it("drops messages newer than the snapshotted stream cursor", () => {
    expect(
      messagesThroughSeq(
        [{ seq: 40 }, { seq: 41 }, { seq: 42 }],
        41,
      ).map((row) => row.seq),
    ).toEqual([40, 41]);
  });
});
