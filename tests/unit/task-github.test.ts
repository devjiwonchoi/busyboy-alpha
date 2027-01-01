import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import {
  githubCallCount,
  markTestGithubDisconnected,
  resetGithubCallCountsForTests,
  taskTargetsRepository,
} from "@/lib/task-github";
import { createFakeSandboxSession } from "../fake-sandbox";

describe("task GitHub targeting", () => {
  beforeEach(async () => {
    await resetDbForTests();
    resetGithubCallCountsForTests();
  });

  it("treats web screenshot tasks as non-repo work", () => {
    expect(
      taskTargetsRepository({
        intention: "open example.com, screenshot, tell me the h1",
        endState: "The h1 is reported",
        steps: ["Open example.com", "Capture a screenshot", "Report the h1"],
      }),
    ).toBe(false);
  });

  it("treats explicit repos, code changes, and pull requests as repo work", () => {
    expect(
      taskTargetsRepository({
        intention: "Update README on https://github.com/acme/web-app",
        endState: "README is updated",
        steps: ["Edit README"],
      }),
    ).toBe(true);
    expect(
      taskTargetsRepository({
        intention: "Open a pull request that documents local setup",
        endState: "PR is open",
        steps: ["Open a pull request"],
      }),
    ).toBe(true);
    expect(
      taskTargetsRepository({
        intention: "update the homepage",
        endState: "It should update the homepage",
        steps: ["edit", "screenshot"],
      }),
    ).toBe(true);
  });

  it("runs a non-repo sandbox task without minting a GitHub token", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "open example.com, screenshot, tell me the h1",
      endState: "The h1 is reported",
      steps: ["Open example.com"],
      priority: 1,
      status: "in_progress",
    });
    const session = createFakeSandboxSession();
    const factoryCalls: Array<{ repoUrl?: string }> = [];
    await runTaskInSandbox({
      taskId: task.id,
      userId: "tester",
      intention: "open example.com, screenshot, tell me the h1",
      endState: "The h1 is reported",
      steps: ["Open example.com"],
      projectMemory: [],
      sandboxFactory: async (opts) => {
        factoryCalls.push({ repoUrl: opts.repoUrl });
        return session;
      },
      generateTextFn: (async () => ({
        text: "The h1 is Example Domain.\nMEMORY_NOTE: read the public page",
      })) as never,
    });
    expect(factoryCalls).toEqual([{ repoUrl: undefined }]);
    expect(githubCallCount("tester")).toBe(0);
  });

  it("posts the written non-repo note in the sandbox chat result", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "open example.com and tell me the h1",
      endState: "The h1 is delivered in chat",
      steps: ["Open example.com"],
      priority: 1,
      status: "in_progress",
    });
    const result = await runTaskInSandbox({
      taskId: task.id,
      userId: "tester",
      intention: "open example.com and tell me the h1",
      endState: "The h1 is delivered in chat",
      steps: ["Open example.com"],
      projectMemory: [],
      sandboxFactory: async () => createFakeSandboxSession(),
      generateTextFn: (async () => ({
        text: "The h1 is Example Domain.\nSee https://example.com for the page.",
      })) as never,
    });
    expect(result.output).toContain("The h1 is Example Domain.");
    expect(result.output).toContain("https://example.com");
    expect(result.detail).toContain("The h1 is Example Domain.");
  });

  it("uses the mock default repo for connected test users", async () => {
    const previousVitest = process.env.VITEST;
    const previousMock = process.env.BUSYBOY_GITHUB_MOCK;
    process.env.VITEST = "false";
    process.env.BUSYBOY_GITHUB_MOCK = "1";
    try {
      const { resolveTaskRepoFullName } = await import("@/lib/task-github");
      await expect(
        resolveTaskRepoFullName("e2e-user", {
          intention: "Open a pull request that documents local setup",
          endState: "PR is open",
          steps: ["Open a pull request"],
        }),
      ).resolves.toBe("devjiwonchoi/busyboy-alpha");
    } finally {
      process.env.VITEST = previousVitest;
      if (previousMock === undefined) delete process.env.BUSYBOY_GITHUB_MOCK;
      else process.env.BUSYBOY_GITHUB_MOCK = previousMock;
    }
  });

  it("does not give invited users the owner default repo outside unit shims", async () => {
    const previous = process.env.VITEST;
    process.env.VITEST = "false";
    try {
      const { resolveTaskRepoFullName } = await import("@/lib/task-github");
      await expect(
        resolveTaskRepoFullName("invited-user", {
          intention: "Open a pull request that documents local setup",
          endState: "PR is open",
          steps: ["Open a pull request"],
        }),
      ).resolves.toBeNull();
    } finally {
      process.env.VITEST = previous;
    }
  });

  it("parks a repo task immediately when GitHub is disconnected", async () => {
    markTestGithubDisconnected("tester");
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Open a pull request on https://github.com/acme/web-app",
      endState: "PR is open",
      steps: ["Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "acme/web-app",
    });
    await runSubAgent("tester", task.id);
    const latest = await db.getTask(task.id);
    expect(latest?.status).toBe("needs_you");
    expect(latest?.needsYouAction?.label).toBe("Connect GitHub");
    expect(latest?.recoveryAttempt ?? 0).toBe(0);
  });
});
