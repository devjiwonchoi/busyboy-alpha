import { describe, expect, it } from "vitest";
import {
  cardOptionAction,
  defaultCardOptions,
  parseCardOptions,
  resolveCardOptions,
  withCardOptions,
} from "@/lib/card-options";

describe("card options", () => {
  it("keeps model-supplied labels, values, and the recommended flag", () => {
    expect(
      parseCardOptions([
        { label: "Ship it", value: "ship", recommended: true },
        { label: "Wait", value: "wait" },
        { label: "  " },
      ]),
    ).toEqual([
      { label: "Ship it", value: "ship", recommended: true },
      { label: "Wait", value: "wait" },
    ]);
  });

  it("fills plain approval options when the card has none", () => {
    expect(defaultCardOptions({ taskId: "task-1" })).toEqual([
      { label: "Approve", value: "approve", recommended: true },
      { label: "Edit plan", value: "edit" },
    ]);
    expect(withCardOptions({ taskId: "task-1" }).options).toEqual(
      defaultCardOptions({ taskId: "task-1" }),
    );
  });

  it("uses the recovery action label as the recommended option", () => {
    expect(
      resolveCardOptions({
        needsYouAction: { label: "Connect GitHub" },
      }),
    ).toEqual([
      { label: "Connect GitHub", value: "approve", recommended: true },
      { label: "Change the plan", value: "edit" },
      { label: "Stop this task", value: "stop" },
    ]);
  });

  it("rejects jargon in stored option labels", () => {
    expect(
      resolveCardOptions({
        needsYouAction: {
          label:
            "Reset the task's saved branch reference so the runner can create a new branch",
        },
        recoveryExhausted: true,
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
    ).toEqual([
      { label: "Keep going with a smaller goal", value: "approve", recommended: true },
      { label: "Change the plan", value: "edit" },
      { label: "Stop this task", value: "stop" },
    ]);
  });

  it("treats a custom value as the user's answer", () => {
    expect(cardOptionAction({ label: "Ship it", value: "ship" })).toBe("answer");
    expect(cardOptionAction({ label: "Approve", value: "approve" })).toBe("approve");
    expect(cardOptionAction({ label: "Edit plan", value: "edit" })).toBe("edit");
    expect(cardOptionAction({ label: "Stop this task", value: "stop" })).toBe("stop");
  });
});
