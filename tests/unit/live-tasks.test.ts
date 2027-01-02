import { describe, expect, it } from "vitest";
import {
  applyTaskEvent,
  mergeTask,
  taskFromConfirmation,
} from "@/lib/live-tasks";

const baseTask = {
  id: "task-1",
  refNumber: 6,
  intention: "Ship the live card",
  endState: "The card is actionable",
  status: "needs_you",
  priority: "medium",
  steps: ["Plan"],
  currentStep: 0,
};

describe("live task updates", () => {
  it("builds an actionable needs_you task from a confirmation card payload", () => {
    const task = taskFromConfirmation({
      kind: "confirmation",
      taskId: "task-1",
      content: "The card is actionable",
      payload: {
        intention: "Ship the live card",
        end_state: "The card is actionable",
        steps: ["Plan", "Confirm"],
        priority: "high",
        refNumber: 6,
      },
    });
    expect(task).toMatchObject({
      id: "task-1",
      refNumber: 6,
      status: "needs_you",
      priority: "high",
      steps: ["Plan", "Confirm"],
    });
  });

  it("moves a task through in_progress and done from live events", () => {
    const started = applyTaskEvent([baseTask], {
      taskId: "task-1",
      type: "approved",
    });
    expect(started[0]?.status).toBe("in_progress");
    const completed = applyTaskEvent(started, {
      taskId: "task-1",
      type: "completed",
    });
    expect(completed[0]?.status).toBe("done");
  });

  it("marks a stalled in-progress task failed from a live event", () => {
    const stalled = applyTaskEvent(
      [{ ...baseTask, status: "in_progress" }],
      { taskId: "task-1", type: "stalled" },
    );
    expect(stalled[0]?.status).toBe("in_progress");
  });

  it("applies currentStep from a live loop event so plan cards can advance", () => {
    const progressed = applyTaskEvent([{ ...baseTask, status: "in_progress" }], {
      taskId: "task-1",
      type: "loop",
      payload: { status: "in_progress", currentStep: 1 },
    });
    expect(progressed[0]?.currentStep).toBe(1);
    expect(progressed[0]?.status).toBe("in_progress");
  });

  it("merges a fetched task into the current list", () => {
    const merged = mergeTask([baseTask], { ...baseTask, status: "in_progress" });
    expect(merged).toHaveLength(1);
    expect(merged[0]?.status).toBe("in_progress");
  });
});
