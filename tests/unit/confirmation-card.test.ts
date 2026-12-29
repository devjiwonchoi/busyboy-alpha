import { describe, expect, it } from "vitest";
import {
  canRetryTask,
  confirmationDecision,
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
});
