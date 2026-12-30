import { describe, expect, it } from "vitest";
import {
  maxMessageSeq,
  mergeLoadedMessages,
  type MergeableChatMessage,
} from "@/lib/chat-messages";

describe("mergeLoadedMessages", () => {
  it("keeps a just-sent message when a stale history snapshot arrives later", () => {
    const loaded: MergeableChatMessage[] = [
      {
        id: "old",
        seq: 1,
        role: "user",
        kind: "user",
        content: "earlier",
      },
    ];
    const current: MergeableChatMessage[] = [
      ...loaded,
      {
        id: "persisted-new",
        seq: 2,
        role: "user",
        kind: "user",
        content: "hello reconnect 1",
      },
    ];

    expect(mergeLoadedMessages(loaded, current).map((row) => row.id)).toEqual([
      "old",
      "persisted-new",
    ]);
    expect(maxMessageSeq(loaded, 2)).toBe(2);
  });

  it("drops the optimistic bubble once history already has the same user text", () => {
    const loaded: MergeableChatMessage[] = [
      {
        id: "server-1",
        seq: 4,
        role: "user",
        kind: "user",
        content: "hello reconnect 1",
      },
    ];
    const current: MergeableChatMessage[] = [
      {
        id: "optimistic-1",
        role: "user",
        kind: "user",
        content: "hello reconnect 1",
        pending: true,
      },
    ];

    expect(mergeLoadedMessages(loaded, current)).toEqual(loaded);
  });
});
