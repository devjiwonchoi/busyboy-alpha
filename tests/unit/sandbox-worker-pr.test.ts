import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import {
  judgeTaskEndState,
  setEndStateJudgeForTests,
  unmetPublishEndState,
} from "@/lib/agent/task-end-state";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";

describe("sandbox worker end-state gate", () => {
  it("does not treat a missing diff as an automatic unmet end state", () => {
    expect(
      unmetPublishEndState({
        changedFiles: [],
        prUrl: null,
        endState: "README.md is read and summarized.",
      }),
    ).toBeNull();
  });

  it("lets the model judge a read-only end state from evidence", async () => {
    const judgment = await judgeTaskEndState({
      intention: "Inspect README.md",
      endState: "README.md is read and summarized.",
      steps: ["Read README.md"],
      changedFiles: [],
      prUrl: null,
      workerSummary: "README.md is read and summarized.",
      allowModel: false,
    });
    expect(judgment.met).toBe(true);
  });
});

describe("sandbox worker PR flow", () => {
  beforeEach(async () => {
    await resetDbForTests();
    setEndStateJudgeForTests(null);
  });

  afterEach(() => {
    setEndStateJudgeForTests(null);
  });

  it("completes a read-only task without a diff when the model says the end state is met", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Inspect README.md",
      endState: "README.md is read and summarized.",
      steps: ["Read README.md", "Summarize the current README"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({
      files: { "README.md": "# busyboy-alpha\n" },
    });
    setEndStateJudgeForTests(async (input) => ({
      met: input.changedFiles.length === 0 && /summarized/i.test(input.workerSummary ?? ""),
      evidence: input.workerSummary ?? "The worker reported the end state.",
    }));

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: "ghs_installation_token",
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          run_shell: { execute: (input: { command: string }) => Promise<unknown> };
        };
      }) => {
        await tools.run_shell.execute({
          command: "sed -n '1,220p' README.md",
        });
        return { text: "README.md is read and summarized.\nMEMORY_NOTE: inspected only" };
      }) as never,
      fetchFn: (async () => {
        throw new Error("GitHub PR API must not be called when no files changed");
      }) as typeof fetch,
    });

    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("done");
    expect(output).not.toMatch(/changed no files/i);
    expect(session.commands.join("\n")).not.toMatch(/git push/);
    const events = await db.listTaskEvents(task.id);
    expect(events.some((event) => event.type === "completed")).toBe(true);
    expect(events.some((event) => event.type === "incomplete")).toBe(false);
  });

  it("exports worker edits and opens a pull request through the Git Data API", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({
      files: { "README.md": "# busyboy-alpha\n" },
    });
    const github = mockGithubPublishFetch();

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async (opts) => {
        expect(opts.repoUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha.git");
        expect(opts.githubToken).toBeUndefined();
        return session;
      },
      githubToken: "ghs_installation_token",
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          read_file: { execute: (input: { path: string }) => Promise<unknown> };
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
        };
      }) => {
        await tools.read_file.execute({ path: "README.md" });
        await tools.write_file.execute({
          path: "README.md",
          content: [
            "# busyboy-alpha",
            "",
            "GitHub App env: GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET.",
            "Callback URL: /api/github/callback",
            "",
          ].join("\n"),
        });
        return {
          text: "Documented GitHub App setup in README.md. PR 생성은 후속 자동화에 위임, 확인 안 함\nMEMORY_NOTE: README now lists GitHub App env vars",
        };
      }) as never,
      fetchFn: github.fetchFn,
    });

    expect(session.commands.join("\n")).not.toMatch(/git push/);
    expect(session.commands.join("\n")).not.toContain("ghs_installation_token");
    expect(github.calls.some((call) => call.url.endsWith("/git/blobs"))).toBe(true);
    expect(github.calls.some((call) => call.url.endsWith("/git/trees"))).toBe(true);
    const commitCall = github.calls.find(
      (call) => call.url.endsWith("/git/commits") && call.method === "POST",
    );
    expect(commitCall).toBeTruthy();
    expect(commitCall?.body).toMatchObject({
      author: {
        name: "busyboy-alpha-devjiwonchoi[bot]",
        email: "374463677+busyboy-alpha-devjiwonchoi[bot]@users.noreply.github.com",
      },
      committer: {
        name: "busyboy-alpha-devjiwonchoi[bot]",
        email: "374463677+busyboy-alpha-devjiwonchoi[bot]@users.noreply.github.com",
      },
    });
    expect(JSON.stringify(commitCall?.body ?? {})).not.toMatch(/co-authored-by/i);
    expect(github.calls.some((call) => call.url.endsWith("/git/refs") && call.method === "POST")).toBe(
      true,
    );
    expect(github.calls.some((call) => call.url.endsWith("/pulls") && call.method === "POST")).toBe(
      true,
    );
    expect(github.calls.every((call) => call.auth === "Bearer ghs_installation_token")).toBe(
      true,
    );
    expect(output).toContain("[PR #42](https://github.com/devjiwonchoi/busyboy-alpha/pull/42)");
    expect(output).not.toContain("README.md");
    expect(output).not.toContain("Commands run:");
    expect(output.split("\n").filter(Boolean).length).toBeLessThanOrEqual(3);
    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("ready_for_review");
    expect(finished?.status).not.toBe("done");
    expect(finished?.result).toContain(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
    );
    expect(finished?.result).toContain("Commands run:");
    const results = (await db.listMessages()).filter((row) => row.kind === "result");
    expect(
      results.some(
        (row) =>
          row.payload?.prUrl === "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
      ),
    ).toBe(true);
    const ready = results.find((row) => Array.isArray(row.payload?.changedFiles));
    expect(ready?.content).toContain("https://github.com/devjiwonchoi/busyboy-alpha/pull/42");
    expect(ready?.payload).toMatchObject({
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
      changedFiles: ["README.md"],
    });
  });

  it("fails closed and does not publish when the write token is missing", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({
      files: { "README.md": "# busyboy-alpha\n" },
    });

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: null,
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
        };
      }) => {
        await tools.write_file.execute({
          path: "README.md",
          content: "# busyboy-alpha\n\nupdated\n",
        });
        return { text: "Updated README.\nMEMORY_NOTE: README updated" };
      }) as never,
      fetchFn: (async () => {
        throw new Error("GitHub PR API must not be called without a write token");
      }) as typeof fetch,
    });

    expect(session.commands.join("\n")).not.toMatch(/git push/);
    expect(output).toContain("The task could not be finished.");
    expect(output).not.toContain("devjiwonchoi/busyboy-alpha");
    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();
    expect((await db.getTask(task.id))?.status).not.toBe("done");
    const recorded = JSON.stringify(await db.listTaskEvents(task.id));
    expect(recorded).toMatch(/GitHub write access/);
  });

  it("retries a committed local diff by publishing through the Git Data API", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({
      files: { "README.md": "# busyboy-alpha\n\nalready committed\n" },
      committedFiles: ["README.md"],
    });
    const github = mockGithubPublishFetch({
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/7",
    });

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: "ghs_installation_token",
      generateTextFn: (async () => ({
        text: "Local commit already present.\nMEMORY_NOTE: retry publish",
      })) as never,
      fetchFn: github.fetchFn,
    });

    expect(session.commands.join("\n")).not.toMatch(/git push/);
    expect(github.calls.some((call) => call.url.endsWith("/git/refs"))).toBe(true);
    expect(output).toContain("[PR #7](https://github.com/devjiwonchoi/busyboy-alpha/pull/7)");
    expect((await db.getTask(task.id))?.status).toBe("ready_for_review");
    expect((await db.getTask(task.id))?.status).not.toBe("done");
  });

  it("refuses gh and git push from the worker shell", async () => {
    const session = createFakeSandboxSession();
    const result = await runTaskInSandbox({
      taskId: "abcdef12-3456",
      intention: "inspect repo",
      endState: "It should inspect the repo",
      steps: ["look around"],
      projectMemory: [],
      session,
      githubToken: null,
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          run_shell: {
            execute: (input: { command: string }) => Promise<{
              exitCode: number;
              stderr: string;
            }>;
          };
        };
      }) => {
        const gh = await tools.run_shell.execute({ command: "gh auth status" });
        const push = await tools.run_shell.execute({ command: "git push origin HEAD" });
        expect(gh.exitCode).toBe(1);
        expect(push.exitCode).toBe(1);
        expect(gh.stderr).toMatch(/GitHub CLI is not used/);
        return { text: "Inspected.\nMEMORY_NOTE: inspection only" };
      }) as never,
    });
    expect(result.changedFiles).toEqual([]);
    expect(session.commands).not.toContain("gh auth status");
    expect(session.commands).not.toContain("git push origin HEAD");
  });
});
