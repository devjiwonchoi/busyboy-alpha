import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { executeApprovedTask } from "@/lib/agent/worker";
import {
  FORCE_ROUTER_ERROR_MESSAGE,
  FORCE_WORKER_ERROR_INTENTION,
} from "@/lib/agent/mock-provider";

describe("error messages", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("writes a kind=error assistant message with the real router error and redacted secrets", async () => {
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: FORCE_ROUTER_ERROR_MESSAGE,
    });

    await runMainRouter("tester", message.id);

    const messages = await db.listMessages();
    const error = messages.find((row) => row.kind === "error");
    expect(error?.role).toBe("assistant");
    expect(error?.content).toContain("GatewayAuthenticationError");
    expect(error?.content).toContain("401");
    expect(error?.content).toContain("Forced router failure");
    expect(error?.content).toContain("[redacted]");
    expect(error?.content).not.toContain("sk-testsecretvalue");
    expect(error?.content).not.toContain("Bearer test-secret-token");
    expect(error?.content).not.toContain("Something went wrong while handling that message");
    expect(error?.payload).toMatchObject({
      errorName: "GatewayAuthenticationError",
      statusCode: 401,
    });
  });

  it("writes a kind=error assistant message when worker execution fails", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: FORCE_WORKER_ERROR_INTENTION,
      endState: "It should fail clearly",
      steps: ["explode"],
      priority: 1,
      status: "in_progress",
    });

    await expect(executeApprovedTask("tester", task.id)).rejects.toThrow(
      /Forced worker failure/,
    );

    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();
    const failed = await db.getTask(task.id);
    expect(failed?.status).toBe("needs_you");
    expect(failed?.status).not.toBe("canceled");
    const messages = await db.listMessages();
    const error = messages.find((row) => row.kind === "error");
    expect(error?.role).toBe("assistant");
    expect(error?.taskId).toBe(task.id);
    expect(error?.content).toBe(
      "The task could not be finished.\nRetry the task or edit the end state.",
    );
    expect(error?.content).not.toContain("Forced worker failure");
    expect(error?.content).not.toContain("postgres://user:s3cret@");
    expect(failed?.result).toContain("GatewayInternalServerError");
    expect(failed?.result).toContain("503");
    expect(failed?.result).toContain("Forced worker failure");
    expect(failed?.result).toContain("[redacted]");
    expect(failed?.result).not.toContain("postgres://user:s3cret@");
  });
});
