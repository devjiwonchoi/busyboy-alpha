import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import type { SandboxSession } from "@/lib/agent/sandbox";
import { unmetSandboxEndState } from "@/lib/agent/task-end-state";

type FakeSession = SandboxSession & {
  commands: string[];
  files: Map<string, string>;
  original: Map<string, string>;
  pushes: Array<{ owner: string; repo: string; branch: string; token: string }>;
  committed: boolean;
  committedFiles: string[];
  runGitPush(input: {
    owner: string;
    repo: string;
    branch: string;
    token: string;
  }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
};

function gitStatus(session: FakeSession): string {
  const lines: string[] = [];
  const paths = new Set([...session.original.keys(), ...session.files.keys()]);
  for (const path of [...paths].sort()) {
    const before = session.original.get(path);
    const after = session.files.get(path);
    if (before === after) continue;
    if (before == null) lines.push(`?? ${path}`);
    else if (after == null) lines.push(` D ${path}`);
    else lines.push(` M ${path}`);
  }
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

function createWorkingTreeSession(): FakeSession {
  const files = new Map<string, string>([["README.md", "# busyboy-alpha\n"]]);
  const session: FakeSession = {
    commands: [],
    files,
    original: new Map(files),
    pushes: [],
    committed: false,
    committedFiles: [],
    async runShell(command: string) {
      session.commands.push(command);
      return { exitCode: 0, stdout: `ran:${command}`, stderr: "" };
    },
    async runArgv(cmd: string, args: string[]) {
      const command = [cmd, ...args].join(" ");
      session.commands.push(command);
      if (command === "git rev-parse --is-inside-work-tree") {
        return { exitCode: 0, stdout: "true\n", stderr: "" };
      }
      if (command === "git status --short") {
        return { exitCode: 0, stdout: gitStatus(session), stderr: "" };
      }
      if (command === "git diff --stat") {
        const status = gitStatus(session).trim();
        return {
          exitCode: 0,
          stdout: status ? " README.md | 2 +-\n" : "",
          stderr: "",
        };
      }
      if (command.startsWith("git commit ")) {
        if (gitStatus(session) === "") {
          return {
            exitCode: 1,
            stdout: "nothing to commit, working tree clean",
            stderr: "",
          };
        }
        session.committed = true;
        session.original = new Map(session.files);
        session.committedFiles = ["README.md"];
        return { exitCode: 0, stdout: "committed", stderr: "" };
      }
      if (
        command === "git diff --name-only origin/main...HEAD" ||
        command === "git diff --name-only main...HEAD"
      ) {
        return {
          exitCode: 0,
          stdout: session.committedFiles.join("\n"),
          stderr: "",
        };
      }
      if (command === "git diff --stat origin/main...HEAD") {
        return {
          exitCode: 0,
          stdout: session.committedFiles.length > 0 ? " README.md | 2 +-\n" : "",
          stderr: "",
        };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
    async runGitPush(input) {
      session.pushes.push(input);
      session.commands.push(`git push origin ${input.branch}`);
      return { exitCode: 0, stdout: "pushed", stderr: "" };
    },
    async readFile(path: string) {
      const relative = path.replace(/^\/vercel\/(?:busyboy-alpha\/)?/, "");
      return session.files.get(relative) ?? session.files.get(path) ?? null;
    },
    async writeFile(path: string, content: string) {
      const relative = path.replace(/^\/vercel\/(?:busyboy-alpha\/)?/, "");
      session.files.set(relative, content);
    },
    async stop() {},
  };
  return session;
}

describe("sandbox worker end-state gate", () => {
  it("treats a PR end state with no diff as unmet", () => {
    expect(
      unmetSandboxEndState({
        intention: "Document GitHub App env vars",
        endState: "PR is open",
        steps: ["edit README.md", "open a PR"],
        changedFiles: [],
        prUrl: null,
      }),
    ).toMatch(/changed no files|no pull request/i);
  });
});

describe("sandbox worker PR flow", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("does not mark a code-change task Done when the worker produces no diff or PR", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention:
        "devjiwonchoi/busyboy-alpha 레포의 README.md에 GitHub App 연동 환경변수를 문서화하는 PR을 올려줘",
      endState: "PR is open",
      steps: [
        "README.md를 확인한다",
        "환경변수와 콜백 URL을 문서화한다",
        "변경을 커밋한다",
        "PR을 연다",
      ],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createWorkingTreeSession();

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
        await tools.run_shell.execute({ command: "git status --short --branch" });
        await tools.run_shell.execute({ command: "gh auth status" });
        await tools.run_shell.execute({
          command: "sed -n '1,220p' README.md",
        });
        return { text: "Sandbox run finished.\nMEMORY_NOTE: inspected only" };
      }) as never,
      fetchFn: (async () => {
        throw new Error("GitHub PR API must not be called when no files changed");
      }) as typeof fetch,
    });

    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("needs_you");
    expect(finished?.status).not.toBe("done");
    expect(output).toMatch(/end state was not met/i);
    expect(session.pushes).toEqual([]);
    expect(session.committed).toBe(false);
    const error = (await db.listMessages()).find((row) => row.kind === "error");
    expect(error?.role).toBe("assistant");
    expect(error?.content).toMatch(/changed no files|no pull request was opened/i);
    expect(error?.content).toContain("PR is open");
    const events = await db.listTaskEvents(task.id);
    expect(events.some((event) => event.type === "completed")).toBe(false);
    expect(events.some((event) => event.type === "incomplete")).toBe(true);
  });

  it("commits worker edits and opens a pull request through the GitHub API", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createWorkingTreeSession();
    const fetchCalls: Array<{ url: string; body: unknown; auth: string | null }> = [];

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async (opts) => {
        expect(opts.repoUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha.git");
        expect(opts.githubToken).toBe("ghs_installation_token");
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
          text: "Documented GitHub App setup in README.md.\nMEMORY_NOTE: README now lists GitHub App env vars",
        };
      }) as never,
      fetchFn: (async (url, init) => {
        fetchCalls.push({
          url: String(url),
          body: init?.body ? JSON.parse(String(init.body)) : null,
          auth: new Headers(init?.headers).get("authorization"),
        });
        return new Response(
          JSON.stringify({
            html_url: "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
          }),
          { status: 201 },
        );
      }) as typeof fetch,
    });

    expect(session.commands).toEqual(
      expect.arrayContaining([
        "git rev-parse --is-inside-work-tree",
        "git checkout -b busyboy/task-" + task.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12),
        "git add -A",
      ]),
    );
    expect(session.commands.some((command) => command.startsWith("git commit -m "))).toBe(
      true,
    );
    expect(session.committed).toBe(true);
    expect(session.pushes).toEqual([
      {
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        branch: `busyboy/task-${task.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`,
        token: "ghs_installation_token",
      },
    ]);
    expect(fetchCalls).toEqual([
      {
        url: "https://api.github.com/repos/devjiwonchoi/busyboy-alpha/pulls",
        auth: "Bearer ghs_installation_token",
        body: expect.objectContaining({
          head: `busyboy/task-${task.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`,
          base: "main",
        }),
      },
    ]);
    expect(output).toContain("https://github.com/devjiwonchoi/busyboy-alpha/pull/42");
    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("done");
    const result = (await db.listMessages()).find((row) => row.kind === "result");
    expect(result?.content).toContain("https://github.com/devjiwonchoi/busyboy-alpha/pull/42");
    expect(result?.payload).toMatchObject({
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
      changedFiles: ["README.md"],
    });
  });

  it("does not push when no write token is available", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps, decision: "approve" },
    });
    const session = createWorkingTreeSession();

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

    expect(session.pushes).toEqual([]);
    expect(session.commands.some((command) => command.startsWith("git push"))).toBe(
      false,
    );
    expect(output).toContain(
      "GitHub write access for devjiwonchoi/busyboy-alpha is not available: no write token was minted for this run",
    );
    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("needs_you");
    const confirmation = [...(await db.listMessages())]
      .reverse()
      .find((row) => row.kind === "confirmation" && row.taskId === task.id);
    expect(confirmation?.payload?.decision ?? null).toBeNull();
  });

  it("retries a committed local diff by pushing and opening a pull request", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps, decision: "approve" },
    });
    const session = createWorkingTreeSession();
    session.files.set("README.md", "# busyboy-alpha\n\nalready committed\n");
    session.original = new Map(session.files);
    session.committed = true;
    session.committedFiles = ["README.md"];

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: "ghs_installation_token",
      generateTextFn: (async () => ({
        text: "Local commit already present.\nMEMORY_NOTE: retry publish",
      })) as never,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            html_url: "https://github.com/devjiwonchoi/busyboy-alpha/pull/7",
          }),
          { status: 201 },
        )) as typeof fetch,
    });

    expect(session.pushes).toEqual([
      {
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        branch: `busyboy/task-${task.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`,
        token: "ghs_installation_token",
      },
    ]);
    expect(output).toContain("https://github.com/devjiwonchoi/busyboy-alpha/pull/7");
    expect((await db.getTask(task.id))?.status).toBe("done");
  });

  it("refuses gh and git push from the worker shell", async () => {
    const session = createWorkingTreeSession();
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
