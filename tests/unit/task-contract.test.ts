import { describe, expect, it } from "vitest";
import {
  taskContractCheckTappable,
  taskContractChecks,
  taskContractHref,
  taskContractSteps,
  type TaskContractTask,
} from "@/lib/task-contract";

const base: TaskContractTask = {
  id: "task-1",
  refNumber: 12,
  intention: "Write local setup guide",
  endState: "It should write local setup guide.",
  status: "in_progress",
  steps: ["Align the end state", "Carry out the work", "Verify the result"],
  currentStep: 1,
};

describe("task contract rows", () => {
  it("derives running and pending steps from live task progress", () => {
    expect(taskContractSteps(base).map((step) => step.status)).toEqual([
      "done",
      "running",
      "pending",
    ]);
  });

  it("prefers persisted step and check rows", () => {
    const task: TaskContractTask = {
      ...base,
      stepProgress: [
        {
          id: "step-a",
          sortOrder: 0,
          title: "Align the end state",
          status: "done",
        },
      ],
      checks: [
        {
          id: "check-a",
          sortOrder: 0,
          criterion: "It should write local setup guide.",
          status: "pending",
          checker: "human",
        },
      ],
    };
    expect(taskContractSteps(task)).toHaveLength(1);
    expect(taskContractChecks(task)[0]?.id).toBe("check-a");
    expect(taskContractCheckTappable(task, task.checks![0]!)).toBe(true);
  });

  it("links rows with the public task ref", () => {
    expect(taskContractHref(base, "/steps/1")).toBe("/tasks/12/steps/1");
    expect(taskContractHref(base, "/checks/check-a")).toBe("/tasks/12/checks/check-a");
  });
});
