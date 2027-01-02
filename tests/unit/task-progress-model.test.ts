import { describe, expect, it } from "vitest";
import {
  checkerForCriterion,
  deriveNeedsYouAction,
  loopStepperIndex,
  splitEndStateChecks,
} from "@/lib/task-progress-model";

describe("task progress model", () => {
  it("splits end-state text into check rows", () => {
    expect(
      splitEndStateChecks("It should run the app locally. It should be easy to follow."),
    ).toEqual(["It should run the app locally.", "It should be easy to follow."]);
  });

  it("marks human checks from the criterion text", () => {
    expect(checkerForCriterion("It should run the app locally.")).toBe("auto");
    expect(checkerForCriterion("It should be easy to follow.")).toBe("human");
    expect(checkerForCriterion("It should read clearly to a new customer.")).toBe("human");
  });

  it("maps loop phases onto the five user-facing stages", () => {
    expect(loopStepperIndex("intention", "needs_you")).toBe(0);
    expect(loopStepperIndex("research", "in_progress")).toBe(0);
    expect(loopStepperIndex("plan", "needs_you")).toBe(0);
    expect(loopStepperIndex("align", "needs_you")).toBe(0);
    expect(loopStepperIndex("execute", "in_progress")).toBe(1);
    expect(loopStepperIndex("implement", "in_progress")).toBe(1);
    expect(loopStepperIndex("review", "in_progress")).toBe(2);
    expect(loopStepperIndex("iterate", "in_progress")).toBe(2);
    expect(loopStepperIndex("push", "in_progress")).toBe(3);
    expect(loopStepperIndex("moniterate", "in_progress")).toBe(3);
    expect(loopStepperIndex("monitor", "in_progress")).toBe(3);
    expect(loopStepperIndex("ready_for_review", "ready_for_review")).toBe(3);
    expect(loopStepperIndex("retro", "done")).toBe(4);
  });

  it("uses the structured recovery action label when present", () => {
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result: "GitHub access expired",
        currentStep: 1,
        repoFullName: "acme/web-app",
        needsYouAction: {
          label: "Reconnect GitHub",
          kind: "reconnect_github",
          payload: { href: "/settings" },
          reason: "GitHub rejected the current credentials.",
          attempts: [],
        },
      })?.label,
    ).toBe("Reconnect GitHub");
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result: "GitHub access expired",
        currentStep: 1,
        githubConnected: false,
        repoFullName: "acme/web-app",
        needsYouAction: {
          label: "Reconnect GitHub",
          kind: "reconnect_github",
          payload: { href: "/settings" },
          reason: "GitHub rejected the current credentials.",
          attempts: [],
        },
      })?.label,
    ).toBe("Connect GitHub");
  });

  it("asks to connect GitHub when a repo task has no connection", () => {
    const result = "GitHub write access for acme/web-app is not available: missing token";
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result,
        currentStep: 1,
        repoFullName: "acme/web-app",
        githubConnected: false,
      })?.label,
    ).toBe("Connect GitHub");
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result,
        currentStep: 1,
        repoFullName: "acme/web-app",
        githubConnected: true,
      })?.label,
    ).toBe("Reconnect GitHub");
  });

  it("does not treat a research note about GitHub tokens as a reconnect", () => {
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result:
          "GitHub stars rose after the design tokens shipped. The note mentions GitHub tokens only as a research finding.",
        currentStep: 1,
      })?.type,
    ).toBe("retry");
  });

  it("reconnects a repo task from a structured GitHub error", () => {
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result: "GitHub write access for acme/web-app is not available: missing token",
        currentStep: 1,
        repoFullName: "acme/web-app",
        githubConnected: true,
      })?.label,
    ).toBe("Reconnect GitHub");
  });

  it("does not reconnect a non-repo task from a structured GitHub error", () => {
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result: "GitHub write access for acme/web-app is not available: missing token",
        currentStep: 1,
      })?.type,
    ).toBe("retry");
  });

  it("ignores a stored reconnect on a task with no repository", () => {
    expect(
      deriveNeedsYouAction({
        status: "needs_you",
        result: "The note is finished.",
        currentStep: 1,
        needsYouAction: {
          label: "Reconnect GitHub",
          kind: "reconnect_github",
          payload: { href: "/settings" },
          reason: "GitHub rejected the current credentials.",
          attempts: [],
        },
      })?.type,
    ).toBe("retry");
  });
});
