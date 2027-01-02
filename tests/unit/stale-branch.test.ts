import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { flushBackgroundWorkForTests } from "@/lib/schedule";
import {
  FORCE_STALE_BRANCH_INTENTION,
} from "@/lib/agent/mock-provider";
import { executeApprovedTask } from "@/lib/agent/worker";
import { isStaleSavedBranchFailure } from "@/lib/stale-branch";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { createFakeSandboxSession } from "../fake-sandbox";

describe("stale saved branch recovery", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.BUSYBOY_RECOVERY_BACKOFF_MS = "0";
    process.env.BUSYBOY_RECOVERY_MAX_ATTEMPTS = "3";
  });

  it("recognizes a saved branch that Git cannot resolve", () => {
    expect(
      isStaleSavedBranchFailure(
        "Could not check out existing branch busyboy/task-stale: pathspec did not match",
      ),
    ).toBe(true);
    expect(isStaleSavedBranchFailure("Forced worker failure")).toBe(false);
  });

  it("resets a stale saved branch and finishes without a needs-you card", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: `Write the GitHub App docs ${FORCE_STALE_BRANCH_INTENTION}`,
      endState: "The README explains the GitHub App.",
      steps: ["Draft the section"],
      status: "in_progress",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps, decision: "approve" },
    });

    await expect(executeApprovedTask("tester", task.id)).rejects.toThrow(
      /Could not check out existing branch/,
    );
    await flushBackgroundWorkForTests();

    const finished = await db.getTask(task.id);
    expect(finished?.status).toMatch(/done|ready_for_review|in_progress/);
    expect(finished?.needsYouAction ?? null).toBeNull();
    const cards = (await db.listMessages()).filter(
      (row) =>
        row.kind === "confirmation" &&
        row.taskId === task.id &&
        row.payload?.recoveryExhausted === true,
    );
    expect(cards).toHaveLength(0);
    const events = await db.listTaskEvents(task.id);
    expect(events.some((event) => event.type === "stale_branch_reset")).toBe(true);
  });

  it("creates a fresh working branch when the saved branch is missing", async () => {
    const session = createFakeSandboxSession();
    const original = session.runArgv.bind(session);
    session.runArgv = async (cmd, args) => {
      const gitArgs = args[0] === "-c" ? args.slice(2) : args;
      if (cmd === "git" && gitArgs[0] === "checkout" && gitArgs[1] === "busyboy/task-missing") {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "pathspec 'busyboy/task-missing' did not match any file(s) known to git",
        };
      }
      return original(cmd, args);
    };

    const result = await runTaskInSandbox({
      taskId: "task-stale-branch",
      intention: "Update the README in acme/web-app",
      endState: "The README is updated",
      steps: ["Edit the README"],
      projectMemory: [],
      session,
      repoUrl: "https://github.com/acme/web-app.git",
      repoFullName: "acme/web-app",
      githubToken: null,
      reuseExisting: true,
      targetBranch: "busyboy/task-missing",
      generateTextFn: (async () => ({
        text: "Updated the README.\nMEMORY_NOTE: started a fresh branch",
      })) as never,
    });
    expect(result.branch).toMatch(/^busyboy\/task-/);
    expect(result.branch).not.toBe("busyboy/task-missing");
    expect(session.commands.some((command) => command.includes("checkout -b"))).toBe(
      true,
    );
  });
});
