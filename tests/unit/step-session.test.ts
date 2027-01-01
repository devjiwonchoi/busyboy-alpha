import { describe, expect, it } from "vitest";
import { buildStepSession, resolveStepIndex } from "@/lib/step-session";

describe("step session from task events", () => {
  it("resolves a step by index or title", () => {
    const task = { steps: ["Verify setup", "Document installation"] };
    expect(resolveStepIndex(task, "0")).toBe(0);
    expect(resolveStepIndex(task, "Document installation")).toBe(1);
    expect(resolveStepIndex(task, "9")).toBeNull();
  });

  it("builds a cloud session from step events and attachments", () => {
    const startedAt = new Date("2027-01-01T12:00:00.000Z");
    const finishedAt = new Date("2027-01-01T12:04:00.000Z");
    const session = buildStepSession({
      task: {
        id: "task-1",
        steps: ["Verify setup", "Document installation"],
        currentStep: 1,
        status: "in_progress",
        createdAt: startedAt,
        updatedAt: finishedAt,
        headCommit: null,
      },
      stepIndex: 0,
      events: [
        {
          type: "step_boundary",
          payload: { index: 0 },
          createdAt: startedAt,
        },
        {
          type: "step_activity",
          payload: {
            index: 0,
            event: {
              type: "command",
              command: "npm test",
              output: "ok",
              exitCode: 0,
            },
          },
          createdAt: startedAt,
        },
        {
          type: "step_activity",
          payload: {
            index: 0,
            event: { type: "artifact", artifactIds: ["shot-1"] },
          },
          createdAt: startedAt,
        },
        {
          type: "step_completed",
          payload: { index: 0, summary: "The app runs locally." },
          createdAt: finishedAt,
        },
      ],
      attachments: [
        {
          id: "shot-1",
          filename: "local-app.png",
          contentType: "image/png",
          sizeBytes: 12,
          purpose: "screenshot",
        },
      ],
    });
    expect(session.runnerKind).toBe("cloud");
    expect(session.resumeCommand).toBeNull();
    expect(session.status).toBe("done");
    expect(session.artifacts[0]?.href).toBe("/api/attachments/shot-1");
    expect(session.thread.events?.some((event) => event.type === "command")).toBe(true);
  });

  it("marks the current in-progress step running and a finished task done", () => {
    const startedAt = new Date("2027-01-01T12:00:00.000Z");
    const task = {
      id: "task-1",
      steps: ["Verify setup", "Document installation", "Document running the app"],
      currentStep: 2,
      status: "in_progress",
      createdAt: startedAt,
      updatedAt: startedAt,
      headCommit: null,
    };
    const running = buildStepSession({
      task,
      stepIndex: 2,
      events: [],
      attachments: [],
    });
    expect(running.status).toBe("running");

    const finished = buildStepSession({
      task: { ...task, status: "done", currentStep: 3 },
      stepIndex: 2,
      events: [],
      attachments: [],
    });
    expect(finished.status).toBe("done");
  });
});
