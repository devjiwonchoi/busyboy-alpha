import { beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { gitPushAuthEnv } from "@/lib/agent/sandbox-security";

type RecordedCommand = {
  cmd: string;
  args?: string[];
  env?: Record<string, string>;
};

const recorded: RecordedCommand[] = [];

vi.mock("@vercel/sandbox", () => ({
  Sandbox: {
    create: vi.fn(async () => ({
      cwd: "/vercel",
      async runCommand(input: RecordedCommand) {
        recorded.push({
          cmd: input.cmd,
          args: input.args,
          env: input.env,
        });
        const joined = [input.cmd, ...(input.args ?? [])].join(" ");
        if (joined.includes("rev-parse --is-inside-work-tree")) {
          return {
            exitCode: 0,
            stdout: async () => "true\n",
            stderr: async () => "",
          };
        }
        if (input.cmd === "git" && input.args?.[0] === "push") {
          const header = input.env?.GIT_CONFIG_VALUE_0 ?? "";
          if (!header.startsWith("AUTHORIZATION: basic ")) {
            return {
              exitCode: 128,
              stdout: async () => "",
              stderr: async () =>
                "remote: No anonymous write access.\nfatal: Authentication failed\n",
            };
          }
        }
        return {
          exitCode: 0,
          stdout: async () => "",
          stderr: async () => "",
        };
      },
      async writeFiles() {},
      async readFileToBuffer() {
        return null;
      },
      async stop() {},
    })),
  },
}));

describe("authenticated sandbox git push", () => {
  beforeEach(() => {
    recorded.length = 0;
  });

  it("runs git push with an authenticated extraHeader and keeps the token out of argv", async () => {
    const { createVercelSandboxSession } = await import("@/lib/agent/sandbox");
    const token = "ghs_installation_token_value";
    const session = await createVercelSandboxSession({
      repoUrl: "https://github.com/devjiwonchoi/busyboy-alpha.git",
      timeoutMs: 30_000,
      githubToken: token,
    });

    const result = await session.runGitPush({
      owner: "devjiwonchoi",
      repo: "busyboy-alpha",
      branch: "busyboy/task-abcdef123456",
      token,
    });

    expect(result.exitCode).toBe(0);
    const push = recorded.find(
      (command) => command.cmd === "git" && command.args?.[0] === "push",
    );
    expect(push).toBeTruthy();
    expect(push?.args).toEqual([
      "push",
      "https://github.com/devjiwonchoi/busyboy-alpha.git",
      "HEAD:refs/heads/busyboy/task-abcdef123456",
    ]);
    expect(push?.env).toMatchObject(gitPushAuthEnv(token));
    expect(JSON.stringify(push?.args)).not.toContain(token);
    expect(JSON.stringify(push?.args)).not.toContain("x-access-token");
    expect(recorded.some((command) => command.cmd === "git" && command.args?.includes("config"))).toBe(
      false,
    );
    await session.stop();
  });

  it("refuses to push when the write token is missing", async () => {
    const { createVercelSandboxSession } = await import("@/lib/agent/sandbox");
    const session = await createVercelSandboxSession({
      repoUrl: "https://github.com/devjiwonchoi/busyboy-alpha.git",
      timeoutMs: 30_000,
      githubToken: null,
    });

    const result = await session.runGitPush({
      owner: "devjiwonchoi",
      repo: "busyboy-alpha",
      branch: "busyboy/task-abcdef123456",
      token: "   ",
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      "GitHub write access for devjiwonchoi/busyboy-alpha is not available: no write token was provided for git push",
    );
    expect(
      recorded.some((command) => command.cmd === "git" && command.args?.[0] === "push"),
    ).toBe(false);
    await session.stop();
  });
});
