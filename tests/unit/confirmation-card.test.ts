import { describe, expect, it } from "vitest";
import {
  canRetryTask,
  confirmationDecision,
  isOpenConfirmationDecision,
  shouldShowConfirmationActions,
} from "@/lib/confirmation-card";

describe("confirmation card decisions", () => {
  it("keeps an approved card decided even if the task is needs_you again", () => {
    const decision = confirmationDecision({
      payloadDecision: "approve",
      task: { status: "needs_you", editRequested: false },
    });
    expect(decision).toBe("approve");
    expect(
      shouldShowConfirmationActions({
        isLatest: true,
        tasksReady: true,
        pendingDecision: null,
        decision,
        task: { status: "needs_you", editRequested: false },
      }),
    ).toBe(false);
  });

  it("does not flash actions when a local decision survived a refresh", () => {
    const decision = confirmationDecision({
      payloadDecision: undefined,
      localDecision: "approve",
      task: { status: "needs_you", editRequested: false },
    });
    expect(decision).toBe("approve");
    expect(
      shouldShowConfirmationActions({
        isLatest: true,
        tasksReady: true,
        pendingDecision: null,
        decision,
        task: { status: "needs_you", editRequested: false },
      }),
    ).toBe(false);
  });

  it("shows actions only for an undecided latest needs_you card", () => {
    expect(
      shouldShowConfirmationActions({
        isLatest: true,
        tasksReady: true,
        pendingDecision: null,
        decision: null,
        task: { status: "needs_you", editRequested: false },
      }),
    ).toBe(true);
  });
});

describe("open decision counting", () => {
  it("excludes canceled leftover confirmation cards", () => {
    expect(
      isOpenConfirmationDecision({
        kind: "confirmation",
        payload: { status: "needs_you" },
        taskId: "task-1",
        task: { status: "canceled" },
      }),
    ).toBe(false);
  });

  it("excludes a skipped confirmation even when the task still needs you", () => {
    expect(
      isOpenConfirmationDecision({
        kind: "confirmation",
        payload: { status: "needs_you", skipped: true, decision: "hold" },
        taskId: "task-1",
        task: { status: "needs_you" },
      }),
    ).toBe(false);
  });

  it("counts a live needs_you confirmation", () => {
    expect(
      isOpenConfirmationDecision({
        kind: "confirmation",
        payload: { status: "needs_you" },
        taskId: "task-1",
        task: { status: "needs_you" },
      }),
    ).toBe(true);
  });
});

describe("task retry visibility", () => {
  it("shows retry for Needs You tasks that already ran", () => {
    expect(
      canRetryTask({
        status: "needs_you",
        editRequested: false,
        result: "Changed files:\n- README.md",
        currentStep: 3,
      }),
    ).toBe(true);
  });

  it("hides retry for a plan that is still waiting for first approval", () => {
    expect(
      canRetryTask({
        status: "needs_you",
        editRequested: false,
        result: null,
        currentStep: 0,
      }),
    ).toBe(false);
  });

  it("hides retry for a failed task", () => {
    expect(
      canRetryTask({
        status: "failed",
        editRequested: false,
        result: "This task stopped making progress.",
        currentStep: 1,
      }),
    ).toBe(false);
  });

  it("shows retry only when the needs-you action is a concrete retry", () => {
    expect(
      canRetryTask({
        status: "needs_you",
        result: "temporary outage",
        currentStep: 1,
        needsYouAction: { kind: "reconnect_github" },
      }),
    ).toBe(false);
    expect(
      canRetryTask({
        status: "needs_you",
        result: "temporary outage",
        currentStep: 1,
        needsYouAction: { kind: "custom", payload: { retry: true } },
      }),
    ).toBe(true);
  });
});
