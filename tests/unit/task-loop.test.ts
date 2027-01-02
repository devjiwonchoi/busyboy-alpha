import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { completeTaskAndFanOut } from "@/lib/task-updates";
import { handleGithubWebhookEvent } from "@/lib/github-webhook";
import { flushBackgroundWorkForTests } from "@/lib/schedule";
import {
  listGithubMockPulls,
  resetGithubMock,
  seedGithubMockPull,
} from "@/lib/github-mock";
import { createFakeSandboxSession } from "../fake-sandbox";
import {
  FORCE_CI_ALWAYS_FAIL,
  FORCE_CI_FAIL_THEN_PASS,
} from "@/lib/loop-model";

describe("post-approval pull request loop", () => {
  beforeEach(async () => {
    await resetDbForTests();
    resetGithubMock();
    process.env.BUSYBOY_GITHUB_MOCK = "1";
  });

  afterEach(() => {
    delete process.env.BUSYBOY_GITHUB_MOCK;
    resetGithubMock();
  });

  it("moves from red CI to a fix on the same branch, then ready for review, never Done", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: `Document a PR that covers setup ${FORCE_CI_FAIL_THEN_PASS}`,
      endState: "A pull request is open",
      steps: ["Edit README.md", "Open a pull request"],
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });

    await runSubAgent("tester", task.id);

    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("ready_for_review");
    expect(finished?.status).not.toBe("done");
    expect(finished?.ciState).toBe("passing");
    expect(finished?.prUrl).toContain("/pull/");
    expect(finished?.loopAttempt).toBeGreaterThanOrEqual(1);
  });

  it("never marks a task Done while CI stays red", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: `Document a PR that covers setup ${FORCE_CI_ALWAYS_FAIL}`,
      endState: "A pull request is open",
      steps: ["Edit README.md", "Open a pull request"],
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });

    await runSubAgent("tester", task.id);

    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();
    const finished = await db.getTask(task.id);
    expect(finished?.status).not.toBe("done");
    expect(finished?.status).not.toBe("in_progress");
    expect(finished?.loopError).toMatch(/CI is failing|quality failed|existing branch/i);
    await expect(completeTaskAndFanOut("tester", task.id)).rejects.toThrow(/Done|CI/i);
  });

  it("pushes an existing-branch instruction to the same pull request", async () => {
    const db = createScopedDb("tester");
    seedGithubMockPull({
      number: 29,
      branch: "busyboy/task-existing29",
      title: "Original PR",
    });
    const task = await db.insertTask({
      intention: "Implement a fix for PR #29 and push to the existing branch",
      endState: "PR #29 is updated on its existing branch",
      steps: ["Fix the failing test", "Push to the existing branch"],
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({ files: { "README.md": "# busyboy-alpha\n" } });

    await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
          github_pr_head: {
            execute: (input: { prNumber: number }) => Promise<unknown>;
          };
        };
      }) => {
        const head = (await tools.github_pr_head.execute({ prNumber: 29 })) as {
          branch?: string;
        };
        expect(head.branch).toBe("busyboy/task-existing29");
        await tools.write_file.execute({
          path: "README.md",
          content: "# busyboy-alpha\n\nfixed\n",
        });
        return { text: "Fixed the test.\nMEMORY_NOTE: kept the existing branch" };
      }) as never,
    });

    const finished = await db.getTask(task.id);
    expect(finished?.prUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha/pull/29");
    expect(finished?.headBranch).toBe("busyboy/task-existing29");
    expect(session.commands.join("\n")).toContain("checkout busyboy/task-existing29");
    expect(listGithubMockPulls().map((pull) => pull.number)).toEqual([29]);
  });

  it("records a retro and marks the task Done when a merge webhook arrives", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document a PR that covers setup",
      endState: "A pull request is open",
      steps: ["Edit README.md", "Open a pull request"],
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    await runSubAgent("tester", task.id);
    const ready = await db.getTask(task.id);
    expect(ready?.status).toBe("ready_for_review");

    await handleGithubWebhookEvent({
      event: "pull_request",
      payload: {
        action: "closed",
        repository: { full_name: "devjiwonchoi/busyboy-alpha" },
        pull_request: {
          html_url: ready?.prUrl ?? "",
          number: ready?.prNumber ?? 1,
          merged: true,
          state: "closed",
        },
      },
    });

    const done = await db.getTask(task.id);
    expect(done?.status).toBe("done");
    await flushBackgroundWorkForTests();
    const retro = await db.getRetroByTaskId(task.id);
    expect(retro?.outcome).toBe("merged");
    expect(retro?.wentWell).toBeTruthy();
    expect(retro?.rememberNext).toBeTruthy();
    expect(retro?.wentWell).not.toContain("self-review and green CI");
  });

  it("ignores a merge webhook whose pull request URL is not a GitHub URL", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document a PR that covers setup",
      endState: "A pull request is open",
      steps: ["Edit README.md", "Open a pull request"],
      status: "ready_for_review",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    await db.updateTask(task.id, {
      prUrl: "https://evil.example/pull/1",
      prNumber: 1,
    });

    const result = await handleGithubWebhookEvent({
      event: "pull_request",
      payload: {
        action: "closed",
        repository: { full_name: "devjiwonchoi/busyboy-alpha" },
        pull_request: {
          html_url: "https://evil.example/pull/1",
          number: 1,
          merged: true,
          state: "closed",
        },
      },
    });

    expect(result.handled).toBe(false);
    expect((await db.getTask(task.id))?.status).toBe("ready_for_review");
  });
});
