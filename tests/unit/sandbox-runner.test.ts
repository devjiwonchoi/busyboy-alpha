import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { runSubAgent } from "@/lib/agent/subagent";
import type { SandboxSession } from "@/lib/agent/sandbox";
import {
  getDefaultRepoUrl,
  getGithubToken,
  getSandboxMaxSteps,
  getSandboxTimeoutMs,
  isSandboxEnabled,
} from "@/lib/env";

type FakeSession = SandboxSession & {
  stopCount: number;
  commands: string[];
  files: Map<string, string>;
  pushes: Array<{ owner: string; repo: string; branch: string; token: string }>;
  runGitPush(input: {
    owner: string;
    repo: string;
    branch: string;
    token: string;
  }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
};

function createFakeSession(options?: {
  failOnStop?: boolean;
  gitStatus?: string;
  gitDiff?: string;
}): FakeSession {
  const files = new Map<string, string>([["README.md", "hello"]]);
  const commands: string[] = [];
  const pushes: FakeSession["pushes"] = [];
  const session: FakeSession = {
    stopCount: 0,
    commands,
    files,
    pushes,
    async runShell(command: string) {
      commands.push(command);
      return { exitCode: 0, stdout: `ran:${command}`, stderr: "" };
    },
    async runArgv(cmd: string, args: string[]) {
      const command = [cmd, ...args].join(" ");
      commands.push(command);
      if (command === "git status --short") {
        return {
          exitCode: 0,
          stdout: options?.gitStatus ?? " M README.md\n",
          stderr: "",
        };
      }
      if (command === "git diff --stat") {
        return {
          exitCode: 0,
          stdout: options?.gitDiff ?? " README.md | 2 +-\n",
          stderr: "",
        };
      }
      if (command.startsWith("git diff --name-only ")) {
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      return { exitCode: 0, stdout: `ran:${command}`, stderr: "" };
    },
    async runGitPush(input) {
      pushes.push(input);
      commands.push(`git push origin ${input.branch}`);
      return { exitCode: 0, stdout: "pushed", stderr: "" };
    },
    async readFile(path: string) {
      return files.get(path) ?? null;
    },
    async writeFile(path: string, content: string) {
      files.set(path, content);
    },
    async stop() {
      session.stopCount += 1;
      if (options?.failOnStop) {
        throw new Error("already stopped");
      }
    },
  };
  return session;
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

describe("sandbox env helpers", () => {
  const keys = [
    "BUSYBOY_SANDBOX_ENABLED",
    "BUSYBOY_SANDBOX_MAX_STEPS",
    "BUSYBOY_SANDBOX_TIMEOUT_MS",
    "BUSYBOY_DEFAULT_REPO",
    "GITHUB_TOKEN",
    "BUSYBOY_AGENT_PROVIDER",
    "BUSYBOY_TEST_AUTH",
    "VERCEL",
  ] as const;
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of keys) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    process.env.BUSYBOY_AGENT_PROVIDER = "mock";
    process.env.BUSYBOY_TEST_AUTH = "1";
  });

  it("stays off in mock mode unless explicitly enabled", () => {
    process.env.BUSYBOY_AGENT_PROVIDER = "mock";
    process.env.VERCEL = "1";
    delete process.env.BUSYBOY_SANDBOX_ENABLED;
    expect(isSandboxEnabled()).toBe(false);

    process.env.BUSYBOY_SANDBOX_ENABLED = "1";
    expect(isSandboxEnabled()).toBe(true);
  });

  it("enables on Vercel when not in mock mode", () => {
    delete process.env.BUSYBOY_AGENT_PROVIDER;
    delete process.env.BUSYBOY_TEST_AUTH;
    process.env.VERCEL = "1";
    delete process.env.BUSYBOY_SANDBOX_ENABLED;
    expect(isSandboxEnabled()).toBe(true);

    process.env.BUSYBOY_SANDBOX_ENABLED = "0";
    expect(isSandboxEnabled()).toBe(false);
  });

  it("clamps sandbox caps and reads repo/token helpers", () => {
    process.env.BUSYBOY_SANDBOX_MAX_STEPS = "99";
    process.env.BUSYBOY_SANDBOX_TIMEOUT_MS = "10";
    expect(getSandboxMaxSteps()).toBe(20);
    expect(getSandboxTimeoutMs()).toBe(30_000);

    delete process.env.BUSYBOY_SANDBOX_MAX_STEPS;
    delete process.env.BUSYBOY_SANDBOX_TIMEOUT_MS;
    expect(getSandboxMaxSteps()).toBe(16);
    expect(getSandboxTimeoutMs()).toBe(300_000);

    delete process.env.BUSYBOY_DEFAULT_REPO;
    expect(getDefaultRepoUrl()).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha.git",
    );
    process.env.GITHUB_TOKEN = "  ghp_exampletokenvalue  ";
    expect(getGithubToken()).toBe("ghp_exampletokenvalue");
  });
});

describe("runTaskInSandbox", () => {
  it("always stops the session in finally on success and thrown errors", async () => {
    const success = createFakeSession();
    await runTaskInSandbox({
      taskId: "task-success",
      intention: "inspect repo",
      endState: "It should inspect the repo",
      steps: ["look around"],
      projectMemory: [],
      session: success,
      githubToken: null,
      generateTextFn: (async () => ({
        text: "Inspected.\nMEMORY_NOTE: repo looks healthy",
      })) as never,
    });
    expect(success.stopCount).toBe(1);

    const failing = createFakeSession({ failOnStop: true });
    await expect(
      runTaskInSandbox({
        taskId: "task-fail",
        intention: "inspect repo",
        endState: "It should inspect the repo",
        steps: ["look around"],
        projectMemory: [],
        session: failing,
        githubToken: null,
        generateTextFn: (async () => {
          throw new Error("model exploded");
        }) as never,
      }),
    ).rejects.toThrow(/model exploded/);
    expect(failing.stopCount).toBe(1);

    const stopOnly = createFakeSession({ failOnStop: true });
    await expect(
      runTaskInSandbox({
        taskId: "task-stop",
        intention: "inspect repo",
        endState: "It should inspect the repo",
        steps: ["look around"],
        projectMemory: [],
        session: stopOnly,
        githubToken: null,
        generateTextFn: (async () => ({
          text: "Inspected.\nMEMORY_NOTE: stop still attempted",
        })) as never,
      }),
    ).resolves.toMatchObject({ memoryNote: "stop still attempted" });
    expect(stopOnly.stopCount).toBe(1);
  });

  it("respects maxSteps and records tool calls against a fake session", async () => {
    const session = createFakeSession();
    let modelCalls = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        modelCalls += 1;
        if (modelCalls === 1) {
          return {
            content: [
              {
                type: "tool-call" as const,
                toolCallId: "call-1",
                toolName: "run_shell",
                input: JSON.stringify({ command: "ls" }),
              },
            ],
            finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },
            usage,
            warnings: [],
          };
        }
        if (modelCalls === 2) {
          return {
            content: [
              {
                type: "tool-call" as const,
                toolCallId: "call-2",
                toolName: "read_file",
                input: JSON.stringify({ path: "README.md" }),
              },
            ],
            finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },
            usage,
            warnings: [],
          };
        }
        return {
          content: [
            {
              type: "tool-call" as const,
              toolCallId: `call-${modelCalls}`,
              toolName: "write_file",
              input: JSON.stringify({
                path: "notes.txt",
                content: "from sandbox",
              }),
            },
          ],
          finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },
          usage,
          warnings: [],
        };
      },
    });

    const result = await runTaskInSandbox({
      taskId: "abcdef12-3456",
      intention: "edit readme",
      endState: "It should edit the readme",
      steps: ["edit"],
      projectMemory: ["sibling found the test command"],
      session,
      model,
      maxSteps: 3,
      githubToken: null,
    });

    expect(modelCalls).toBe(3);
    expect(session.commands).toContain("ls");
    expect(session.files.get("README.md")).toBe("hello");
    expect(session.files.get("/vercel/notes.txt")).toBe("from sandbox");
    expect(result.commandsRun).toEqual(
      expect.arrayContaining(["ls", "git status --short", "git diff --stat"]),
    );
    expect(session.commands.join("\n")).not.toContain("x-access-token");
    expect(result.changedFiles).toContain("README.md");
    expect(result.memoryNote.length).toBeGreaterThan(0);
    expect(result.output).toContain(
      "GitHub write access for devjiwonchoi/busyboy-alpha is not available: no write token was minted for this run",
    );
    expect(session.pushes).toEqual([]);
    expect(session.stopCount).toBe(1);
  });
});

describe("runSubAgent sandbox integration", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("persists task events, deliverable, and project memory from a sandbox run", async () => {
    const db = createScopedDb("tester");
    const project = await db.getOrCreateProject("sandbox");
    const task = await db.insertTask({
      projectId: project.id,
      intention: "update readme",
      endState: "It should update the readme",
      steps: ["edit readme"],
      priority: 1,
      status: "in_progress",
    });
    const session = createFakeSession();

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: null,
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          run_shell: { execute: (input: { command: string }) => Promise<unknown> };
          read_file: { execute: (input: { path: string }) => Promise<unknown> };
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
        };
      }) => {
        await tools.run_shell.execute({ command: "pwd" });
        await tools.read_file.execute({ path: "README.md" });
        await tools.write_file.execute({
          path: "README.md",
          content: "updated",
        });
        return {
          text: "Updated README.\nMEMORY_NOTE: README.md now says updated",
        };
      }) as never,
    });

    expect(output).toContain("Updated README.");
    expect(session.stopCount).toBe(1);
    const finished = await db.getTask(task.id);
    expect(finished?.status).toBe("done");
    const events = await db.listEventsAfter(0);
    expect(events.some((event) => event.type === "task_event" && event.data.type === "started")).toBe(
      true,
    );
    expect(
      events.some(
        (event) => event.type === "task_event" && event.data.type === "completed",
      ),
    ).toBe(true);
    const messages = await db.listMessages();
    const deliverable = messages.find((row) => row.kind === "result");
    expect(deliverable?.content).toContain("Updated README.");
    expect(deliverable?.payload).toMatchObject({
      changedFiles: ["README.md"],
    });
    const memories = await db.listMemories("project", project.id);
    expect(memories.some((row) => row.content.includes("README.md now says updated"))).toBe(
      true,
    );
  });

  it("surfaces a kind=error bubble when sandbox execution fails", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "explode in sandbox",
      endState: "It should fail clearly",
      steps: ["boom"],
      priority: 1,
      status: "in_progress",
    });
    const session = createFakeSession();

    await expect(
      runSubAgent("tester", task.id, {
        sandboxFactory: async () => session,
        generateTextFn: (async () => {
          throw new Error("sandbox worker failed: ghp_secretvalue123");
        }) as never,
      }),
    ).rejects.toThrow(/sandbox worker failed/);

    expect(session.stopCount).toBe(1);
    const failed = await db.getTask(task.id);
    expect(failed?.status).toBe("needs_you");
    expect(failed?.status).not.toBe("canceled");
    const error = (await db.listMessages()).find((row) => row.kind === "error");
    expect(error?.role).toBe("assistant");
    expect(error?.content).toContain("sandbox worker failed");
    expect(error?.content).toContain("[redacted]");
    expect(error?.content).not.toContain("ghp_secretvalue123");
  });

  it("lets a failed sandbox task be approved again", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "explode then retry",
      endState: "It should fail clearly",
      steps: ["boom"],
      priority: 1,
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: task.endState,
      taskId: task.id,
      payload: { end_state: task.endState, steps: task.steps },
    });
    const session = createFakeSession();

    const { applyConfirmation } = await import("@/lib/agent/main");
    await db.updateTask(task.id, { status: "in_progress" });
    await expect(
      runSubAgent("tester", task.id, {
        sandboxFactory: async () => session,
        generateTextFn: (async () => {
          throw new Error("sandbox worker failed");
        }) as never,
      }),
    ).rejects.toThrow(/sandbox worker failed/);
    expect((await db.getTask(task.id))?.status).toBe("needs_you");

    await applyConfirmation("tester", task.id, "approve");
    expect((await db.getTask(task.id))?.status).not.toBe("canceled");
  });
});
