import { describe, expect, it } from "vitest";
import { executionContract, isApprovalWaitText } from "@/lib/task-contract";
import { compactPlanCopy } from "@/lib/agent/reply-style";

describe("execution contract", () => {
  it("keeps approval waits out of the stored intention, end state, and steps", () => {
    const wait = "Share a brief research plan for approval and wait";
    expect(isApprovalWaitText(wait)).toBe(true);
    const contract = executionContract({
      intention: wait,
      endState: wait,
      steps: [wait, "Write the launch checklist"],
    });
    expect(contract.intention).toBe("Write the launch checklist");
    expect(contract.endState).toBe("Write the launch checklist");
    expect(contract.steps).toEqual(["Write the launch checklist"]);
    expect(contract.intention).not.toMatch(/wait/i);
    expect(contract.endState).not.toMatch(/wait/i);
  });

  it("drops approval-wait steps when compacting a plan", () => {
    const plan = compactPlanCopy({
      endState: "It should publish the checklist.",
      steps: [
        "Share a brief research plan for approval and wait",
        "Write the launch checklist",
      ],
    });
    expect(plan.steps).toEqual(["Write the launch checklist"]);
    expect(plan.endState).toBe("It should publish the checklist.");
  });
});
