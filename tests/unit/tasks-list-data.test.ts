import { describe, expect, it } from "vitest";
import {
  classifyListTask,
  deriveNeedsYouKind,
  extraNeedsYouRows,
  isTaskStalled,
  sortNeedsYouRows,
  STALE_AFTER_MS,
} from "@/lib/tasks-list-data";

describe("tasks list data", () => {
  it("derives review, approve, and answer from pending state", () => {
    expect(deriveNeedsYouKind({ id: "1", status: "ready_for_review" })).toBe("review");
    expect(deriveNeedsYouKind({ id: "2", status: "needs_you" })).toBe("approve");
    expect(
      deriveNeedsYouKind({ id: "3", status: "needs_you", editRequested: true }),
    ).toBe("answer");
    expect(
      deriveNeedsYouKind({
        id: "4",
        status: "needs_you",
        needsYouAction: { kind: "reconnect_github" },
      }),
    ).toBe("approve");
    expect(
      deriveNeedsYouKind({
        id: "5",
        status: "needs_you",
        needsYouAction: { kind: "custom", payload: { retry: true } },
      }),
    ).toBe("retry");
    expect(
      deriveNeedsYouKind({
        id: "6",
        status: "needs_you",
        needsYouAction: { kind: "approve_scope" },
      }),
    ).toBe("retry");
    expect(
      deriveNeedsYouKind({
        id: "7",
        status: "needs_you",
        needsYouAction: { kind: "add_gateway_key" },
      }),
    ).toBe("approve");
  });

  it("never treats a closed or merged PR as Needs you", () => {
    expect(
      deriveNeedsYouKind({
        id: "1",
        status: "ready_for_review",
        prState: "closed",
      }),
    ).toBeNull();
    expect(
      classifyListTask({
        id: "1",
        status: "ready_for_review",
        prState: "merged",
        intention: "Ship the readme update",
      }).listSection,
    ).toBe("done");
  });

  it("marks failed work and 10 minute idle runs as stalled", () => {
    expect(
      isTaskStalled({
        id: "fail",
        status: "needs_you",
        result: "Worker failed",
        currentStep: 1,
      }),
    ).toBe(true);
    const now = Date.now();
    expect(
      isTaskStalled(
        {
          id: "idle",
          status: "in_progress",
          updatedAt: new Date(now - STALE_AFTER_MS - 1000),
        },
        now,
      ),
    ).toBe(true);
    expect(
      isTaskStalled(
        {
          id: "fresh",
          status: "in_progress",
          updatedAt: new Date(now - 60_000),
        },
        now,
      ),
    ).toBe(false);
  });

  it("orders Needs you as retry, review, approve, then answer", () => {
    const rows = sortNeedsYouRows([
      {
        id: "a",
        kind: "task",
        taskId: "a",
        projectId: null,
        shortTitle: "Answer the edit",
        needsYouKind: "answer",
        actionHref: "/?reply=1",
      },
      {
        id: "r",
        kind: "task",
        taskId: "r",
        projectId: null,
        shortTitle: "Review the pull",
        needsYouKind: "review",
        actionHref: "/tasks/1",
      },
      {
        id: "p",
        kind: "plan",
        taskId: null,
        projectId: "proj",
        shortTitle: "Approve the plan",
        needsYouKind: "approve",
        actionHref: "/?card=1",
      },
    ]);
    expect(rows.map((row) => row.needsYouKind)).toEqual([
      "review",
      "approve",
      "answer",
    ]);
  });

  it("deep-links pending plans to the chat decision card", () => {
    const rows = extraNeedsYouRows({
      plans: [{ id: "plan-1", projectId: "proj-1", status: "needs_you" }],
      projects: [{ id: "proj-1", name: "BusyBoy" }],
      messages: [
        {
          id: "card-9",
          kind: "confirmation",
          payload: { projectPlanId: "plan-1" },
        },
      ],
    });
    expect(rows[0]?.needsYouKind).toBe("approve");
    expect(rows[0]?.actionHref).toBe("/?card=card-9");
  });

  it("keeps derived action kind for deep-link targeting", () => {
    const review = classifyListTask({
      id: "review",
      refNumber: 12,
      status: "ready_for_review",
      intention: "Write a PR that documents review",
    });
    expect(review.needsYouKind).toBe("review");
    expect(review.actionHref).toBe("/tasks/12");

    const approve = classifyListTask(
      {
        id: "approve",
        status: "needs_you",
        intention: "Approve the pending task",
      },
      [
        {
          id: "card-3",
          kind: "confirmation",
          taskId: "approve",
        },
      ],
    );
    expect(approve.needsYouKind).toBe("approve");
    expect(approve.actionHref).toBe("/tasks/approve");

    const answer = classifyListTask(
      {
        id: "answer",
        status: "needs_you",
        editRequested: true,
        intention: "Answer the edit question",
      },
      [
        {
          id: "question-4",
          kind: "assistant",
          taskId: "answer",
        },
      ],
    );
    expect(answer.needsYouKind).toBe("answer");
    expect(answer.actionHref).toBe("/tasks/answer");
  });
});
