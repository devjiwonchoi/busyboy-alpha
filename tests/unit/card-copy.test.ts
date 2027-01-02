import { describe, expect, it } from "vitest";
import {
  hasInternalJargon,
  plainNeedsYouCopy,
  sanitizeConfirmationPayload,
  sanitizeNeedsYouCopy,
} from "@/lib/card-copy";

describe("plain needs-you card copy", () => {
  it("rejects internal jargon and falls back to a plain question", () => {
    expect(
      hasInternalJargon(
        "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout.",
      ),
    ).toBe(true);
    expect(hasInternalJargon("Tried 14 recovery options")).toBe(true);
    expect(
      plainNeedsYouCopy({
        label: "Reset the task's saved branch reference so the runner can create a new branch",
        reason:
          "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout.",
        title: "Reset the task's saved branch reference so the runner can create a new branch",
      }),
    ).toEqual({
      label: "Keep going with a smaller goal",
      reason:
        "This task got stuck. I can continue if you want a smaller goal, or you can change the plan.",
      title: "Should I keep going with a smaller goal?",
    });
  });

  it("keeps a plain owner question", () => {
    expect(
      sanitizeNeedsYouCopy({
        label: "Connect GitHub",
        reason: "GitHub is not connected, so BusyBoy can't read your open tasks.",
      }),
    ).toMatchObject({
      label: "Connect GitHub",
      reason: "GitHub is not connected, so BusyBoy can't read your open tasks.",
    });
    expect(
      sanitizeConfirmationPayload({
        title: "Connect GitHub?",
        reason: "GitHub is not connected.",
        needsYouAction: {
          label: "Connect GitHub",
          reason: "GitHub is not connected.",
        },
      }),
    ).toMatchObject({
      title: "Connect GitHub?",
      reason: "GitHub is not connected.",
    });
  });

  it("replaces jargon in stored option labels", () => {
    expect(
      sanitizeConfirmationPayload({
        title: "Reset the task's saved branch reference so the runner can create a new branch",
        reason:
          "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout.",
        needsYouAction: {
          label:
            "Reset the task's saved branch reference so the runner can create a new branch",
          reason:
            "The runner treats the saved task branch as existing, but Git cannot resolve it in the checkout.",
        },
        options: [
          {
            label:
              "Reset the task's saved branch reference so the runner can create a new branch",
            value: "approve",
            recommended: true,
          },
          { label: "Edit", value: "edit" },
        ],
      }),
    ).toMatchObject({
      title: "Should I keep going with a smaller goal?",
      options: [
        { label: "Keep going with a smaller goal", value: "approve" },
        { label: "Edit", value: "edit" },
      ],
    });
  });
});
