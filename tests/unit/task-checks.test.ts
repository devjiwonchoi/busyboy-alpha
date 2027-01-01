import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { persistStepSession } from "@/lib/runner/step-session";
import { GET as getCheck } from "@/app/api/tasks/[id]/checks/[checkId]/route";
import { POST as approveCheck } from "@/app/api/tasks/[id]/checks/[checkId]/approve/route";
import { POST as retryCheck } from "@/app/api/tasks/[id]/checks/[checkId]/retry/route";
import { GET as getStep } from "@/app/api/tasks/[id]/steps/[stepId]/route";
import { authedRequest } from "../helpers";

const png = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("task checks and step sessions", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  it("returns a check and step session for the owner only", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write local setup guide",
      endState: "It should run the app locally.",
      steps: ["Verify setup on a clean machine"],
      status: "done",
    });
    const session = await persistStepSession({
      userId: "tester",
      taskId: task.id,
      attempt: 1,
      runnerId: "local:macbook",
      runnerKind: "local",
      cli: "claude",
      cliSessionId: "8f3a2c91-6b4e",
      stepIndex: 0,
      stepTitle: "Verify setup on a clean machine",
      thread: {
        messages: [{ role: "assistant", content: "The app runs locally." }],
        toolCalls: [],
        commands: [{ command: "npm test", output: "12 passed", exitCode: 0 }],
        fileEdits: [{ path: "README.md", action: "update", additions: 4, deletions: 2 }],
        commitSha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
      artifacts: [
        {
          name: "local-app.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "command", index: 0 },
          bytes: png,
        },
      ],
    });
    const artifacts = await db.listTaskStepArtifacts(session.id);
    const check = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should run the app locally.",
      kind: "auto",
      status: "passed",
      checkedAt: new Date("2027-01-01T12:41:00.000Z"),
      howChecked: "Ran pnpm dev, opened localhost:3000, and saw the home page.",
      evidence: [
        {
          kind: "screenshot",
          artifactId: artifacts[0]?.id,
          sessionId: session.id,
        },
        { kind: "output", text: "Tests: 12 passed" },
      ],
      sessionId: session.id,
      stepId: "0",
    });

    const checkResponse = await getCheck(
      authedRequest(`http://localhost/api/tasks/${task.id}/checks/${check!.id}`),
      { params: Promise.resolve({ id: task.id, checkId: check!.id }) },
    );
    expect(checkResponse.status).toBe(200);
    const checkPayload = (await checkResponse.json()) as {
      check: { status: string; howChecked: string; evidence: Array<{ kind: string }> };
    };
    expect(checkPayload.check.status).toBe("passed");
    expect(checkPayload.check.howChecked).toContain("localhost:3000");
    expect(checkPayload.check.evidence.map((item) => item.kind)).toEqual([
      "screenshot",
      "output",
    ]);

    const stolen = await getCheck(
      authedRequest(`http://localhost/api/tasks/${task.id}/checks/${check!.id}`, {
        userId: "other",
      }),
      { params: Promise.resolve({ id: task.id, checkId: check!.id }) },
    );
    expect(stolen.status).toBe(404);

    const stepResponse = await getStep(
      authedRequest(`http://localhost/api/tasks/${task.id}/steps/0`),
      { params: Promise.resolve({ id: task.id, stepId: "0" }) },
    );
    expect(stepResponse.status).toBe(200);
    const stepPayload = (await stepResponse.json()) as {
      session: { resumeCommand: string | null; stepTitle: string | null };
    };
    expect(stepPayload.session.stepTitle).toBe("Verify setup on a clean machine");
    expect(stepPayload.session.resumeCommand).toBe("claude --resume 8f3a2c91-6b4e");
  });

  it("approves a human check and retries a failed check", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write local setup guide",
      endState: "It should be easy to follow.",
      steps: ["Document installation"],
      status: "needs_you",
    });
    const human = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should be easy to follow.",
      kind: "human",
      status: "pending",
      howChecked: "Read the updated setup guide.",
    });
    const approved = await approveCheck(
      authedRequest(`http://localhost/api/tasks/${task.id}/checks/${human!.id}/approve`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: task.id, checkId: human!.id }) },
    );
    expect(approved.status).toBe(200);
    expect(((await approved.json()) as { check: { status: string } }).check.status).toBe(
      "passed",
    );

    const failed = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should run the app locally.",
      kind: "auto",
      status: "failed",
      failure: "The home page didn't load.",
    });
    const retried = await retryCheck(
      authedRequest(`http://localhost/api/tasks/${task.id}/checks/${failed!.id}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: task.id, checkId: failed!.id }) },
    );
    expect(retried.status).toBe(200);
    expect(((await retried.json()) as { check: { status: string } }).check.status).toBe(
      "running",
    );
  });
});
