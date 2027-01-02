import { describe, expect, it } from "vitest";
import {
  taskContractChecks,
  taskContractSteps,
} from "@/lib/task-contract-view";

describe("task contract view", () => {
  it("splits end-state checks the same way the detail page does", () => {
    const checks = taskContractChecks({
      id: "task-1",
      intention: "Write a plan",
      endState: "It should run the app locally. It should be easy to follow.",
      status: "needs_you",
      steps: ["Align the end state", "Carry out the work"],
      currentStep: 0,
    });
    expect(checks.map((check) => check.criterion)).toEqual([
      "It should run the app locally.",
      "It should be easy to follow.",
    ]);
    expect(checks.every((check) => check.status === "pending")).toBe(true);
  });

  it("keeps unchecked end-state checks pending when the task failed", () => {
    const checks = taskContractChecks({
      id: "task-1",
      intention: "Write a plan",
      endState: "It should run the app locally.",
      status: "failed",
      steps: ["Carry out the work"],
      currentStep: 0,
      result: "The worker stopped.",
    });
    expect(checks.every((check) => check.status === "pending")).toBe(true);
  });

  it("prefers live step progress when the task list includes it", () => {
    const steps = taskContractSteps({
      id: "task-1",
      intention: "Write a plan",
      endState: "It should work.",
      status: "in_progress",
      steps: ["Align the end state", "Carry out the work"],
      currentStep: 1,
      stepProgress: [
        {
          id: "step-0",
          sortOrder: 0,
          title: "Align the end state",
          status: "done",
        },
        {
          id: "step-1",
          sortOrder: 1,
          title: "Carry out the work",
          status: "running",
        },
      ],
    });
    expect(steps.map((step) => step.status)).toEqual(["done", "running"]);
  });

  it("marks unfinished subtasks canceled when the task is canceled", () => {
    const steps = taskContractSteps({
      id: "task-1",
      intention: "Write a plan",
      endState: "It should work.",
      status: "canceled",
      steps: ["Align the end state", "Carry out the work"],
      currentStep: 1,
      stepProgress: [
        {
          id: "step-0",
          sortOrder: 0,
          title: "Align the end state",
          status: "done",
        },
        {
          id: "step-1",
          sortOrder: 1,
          title: "Carry out the work",
          status: "running",
        },
      ],
    });
    expect(steps.map((step) => step.status)).toEqual(["done", "canceled"]);
  });
});
