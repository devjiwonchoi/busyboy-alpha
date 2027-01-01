import { describe, expect, it } from "vitest";
import {
  messageHasFinalReply,
  openReplyTurns,
  replyProgressLabel,
  statusFromTaskActivity,
} from "@/lib/reply-progress";

describe("reply progress", () => {
  it("falls back to Working on it for an unknown phase", () => {
    expect(replyProgressLabel("nope")).toBe("Working on it");
    expect(replyProgressLabel("searching")).toBe("Searching the web…");
  });

  it("keeps one open turn per unanswered user message", () => {
    const turns = openReplyTurns([
      { id: "u1", role: "user", kind: "user", content: "first" },
      {
        id: "s1",
        role: "assistant",
        kind: "status",
        content: "Thinking",
        payload: { replyProgress: true, inReplyTo: "u1", phase: "thinking" },
      },
      { id: "u2", role: "user", kind: "user", content: "second" },
      {
        id: "s2",
        role: "assistant",
        kind: "status",
        content: "Searching the web…",
        payload: {
          replyProgress: true,
          inReplyTo: "u2",
          phase: "searching",
          webSearch: true,
        },
      },
    ]);
    expect(turns).toEqual([
      { userMessageId: "u1", label: "Thinking", searching: false },
      { userMessageId: "u2", label: "Searching the web…", searching: true },
    ]);
  });

  it("closes the matching turn when a reply carries inReplyTo", () => {
    const turns = openReplyTurns([
      { id: "u1", role: "user", kind: "user", content: "first" },
      { id: "u2", role: "user", kind: "user", content: "second" },
      {
        id: "a2",
        role: "assistant",
        kind: "assistant",
        content: "reply two",
        payload: { inReplyTo: "u2" },
      },
    ]);
    expect(turns.map((turn) => turn.userMessageId)).toEqual(["u1"]);
  });

  it("does not let an unlabeled later reply close an older overlapping turn", () => {
    const turns = openReplyTurns([
      { id: "u1", role: "user", kind: "user", content: "first" },
      { id: "u2", role: "user", kind: "user", content: "second" },
      {
        id: "a2",
        role: "assistant",
        kind: "assistant",
        content: "reply two",
      },
    ]);
    expect(turns.map((turn) => turn.userMessageId)).toEqual(["u1", "u2"]);
  });

  it("does not let a task follow-up close a later unanswered chat turn", () => {
    const turns = openReplyTurns([
      { id: "u1", role: "user", kind: "user", content: "plan this" },
      {
        id: "c1",
        role: "assistant",
        kind: "confirmation",
        content: "end state",
        taskId: "t1",
        payload: { inReplyTo: "u1" },
      },
      { id: "u2", role: "user", kind: "user", content: "hello" },
      {
        id: "r1",
        role: "assistant",
        kind: "result",
        content: "done",
        taskId: "t1",
      },
    ]);
    expect(turns.map((turn) => turn.userMessageId)).toEqual(["u2"]);
  });

  it("treats a legacy unlabeled reply before the next user message as final", () => {
    expect(
      messageHasFinalReply(
        [
          { id: "u1", role: "user", kind: "user" },
          { id: "a1", role: "assistant", kind: "assistant" },
          { id: "u2", role: "user", kind: "user" },
        ],
        "u1",
      ),
    ).toBe(true);
  });

  it("does not treat a later unlabeled reply as the answer to an earlier overlapping message", () => {
    expect(
      messageHasFinalReply(
        [
          { id: "u1", role: "user", kind: "user" },
          { id: "u2", role: "user", kind: "user" },
          { id: "a2", role: "assistant", kind: "assistant" },
        ],
        "u1",
      ),
    ).toBe(false);
  });

  it("maps worker loop phases onto live status labels", () => {
    expect(statusFromTaskActivity({ loopPhase: "execute" })).toBe("Execute");
    expect(statusFromTaskActivity({ loopPhase: "implement" })).toBe("Execute");
    expect(statusFromTaskActivity({ loopPhase: "push" })).toBe("Push");
    expect(statusFromTaskActivity({ loopPhase: "publish" })).toBe("Push");
    expect(statusFromTaskActivity({ loopPhase: "research" })).toBe("Research");
    expect(statusFromTaskActivity({ loopPhase: "moniterate" })).toBe("Moniterate");
    expect(statusFromTaskActivity({ eventType: "started" })).toBe("Working on it");
  });
});
