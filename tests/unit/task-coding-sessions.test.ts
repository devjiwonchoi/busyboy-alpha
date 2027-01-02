import { describe, expect, it } from "vitest";
import {
  codingSessionPrState,
  codingSessionsForTask,
} from "@/lib/task-coding-sessions";
import { taskListState } from "@/lib/task-list-state";

describe("task coding sessions", () => {
  it("maps an open session on a canceled task to canceled", () => {
    expect(codingSessionPrState({ status: "canceled", prState: "open" })).toBe("canceled");
    expect(codingSessionPrState({ status: "canceled", prState: "merged" })).toBe("merged");
    expect(codingSessionPrState({ status: "canceled", prState: "closed" })).toBe("closed");
    expect(codingSessionPrState({ status: "in_progress", prState: "open" })).toBe("open");
  });

  it("lists stored sessions and keeps pull request state off the task list", () => {
    const sessions = codingSessionsForTask({
      id: "signin",
      status: "done",
      shortTitle: "Fix sign-in redirect",
      codingSessions: [
        {
          id: "code1",
          text: "Fix the sign-in redirect",
          prUrl: "https://github.com/example/busyboy-alpha/pull/197",
          prState: "merged",
        },
        {
          id: "code2",
          text: "Try a new redirect handler",
          prUrl: "https://github.com/example/busyboy-alpha/pull/196",
          prState: "closed",
        },
      ],
    });
    expect(sessions.map((session) => session.prState)).toEqual(["merged", "closed"]);
    expect(
      taskListState({
        status: "done",
        codingSessions: [
          {
            id: "code2",
            text: "Document test commands",
            prUrl: "https://github.com/example/busyboy-alpha/pull/166",
            prState: "open",
          },
        ],
      }),
    ).toBe("in_progress");
  });

  it("falls back to the task pull request when no sessions are stored", () => {
    expect(
      codingSessionsForTask({
        id: "readme",
        status: "ready_for_review",
        shortTitle: "Add MVP status to README",
        prUrl: "https://github.com/example/busyboy-alpha/pull/208",
        prState: "open",
      }),
    ).toEqual([
      {
        id: "readme",
        text: "Add MVP status to README",
        prUrl: "https://github.com/example/busyboy-alpha/pull/208",
        prState: "open",
      },
    ]);
  });
});
