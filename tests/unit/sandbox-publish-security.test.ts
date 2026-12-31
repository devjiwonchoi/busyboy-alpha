import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import "../helpers";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";

const commands: Array<{
  cmd?: string;
  args?: string[];
  env?: Record<string, string>;
}> = [];

vi.mock("@vercel/sandbox", () => {
  return {
    Sandbox: {
      create: async (opts: { source?: { username?: string; password?: string } }) => {
        if (opts.source?.username || opts.source?.password) {
          throw new Error("clone must not receive GitHub credentials");
        }
        return {
          cwd: "/vercel",
          async runCommand(input: {
            cmd: string;
            args?: string[];
            env?: Record<string, string>;
          }) {
            commands.push(input);
            const argv = [input.cmd, ...(input.args ?? [])].join(" ");
            const stdout =
              argv.includes("rev-parse --is-inside-work-tree")
                ? "true\n"
                : argv.includes("status --porcelain=v1 -z")
                  ? " M README.md\0"
                  : argv.includes("diff --name-status -z")
                    ? "M\0README.md\0"
                    : argv.includes("diff --stat")
                      ? " README.md | 1 +\n"
                      : "";
            return {
              exitCode: 0,
              async *logs() {
                if (stdout) yield { stream: "stdout", data: stdout };
              },
              stdout: async () => stdout,
              stderr: async () => "",
            };
          },
          async readFile() {
            return Readable.from([Buffer.from("updated readme\n", "utf8")]);
          },
          async writeFiles() {},
          async update() {},
          async stop() {},
        };
      },
    },
  };
});

describe("sandbox publish credential isolation", () => {
  it("never passes a GitHub token into sandbox clone or commands", async () => {
    commands.length = 0;
    const { createVercelSandboxSession } = await import("@/lib/agent/sandbox");
    const github = mockGithubPublishFetch({ token: "ghs_live_publish_token" });
    const session = await createVercelSandboxSession({
      repoUrl: "https://github.com/devjiwonchoi/busyboy-alpha.git",
      timeoutMs: 30_000,
      githubToken: "ghs_live_publish_token",
    });

    const result = await runTaskInSandbox({
      taskId: "abcdef12-3456",
      intention: "edit readme",
      endState: "It should edit the readme",
      steps: ["edit"],
      projectMemory: [],
      session,
      githubToken: "ghs_live_publish_token",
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
          content: "updated readme\n",
        });
        return { text: "Edited.\nMEMORY_NOTE: readme updated" };
      }) as never,
      fetchFn: github.fetchFn,
    });

    expect(result.prUrl).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
    );
    const serialized = JSON.stringify(commands);
    expect(serialized).not.toContain("ghs_live_publish_token");
    expect(serialized).not.toContain("x-access-token");
    expect(serialized).not.toContain("GIT_ASKPASS");
    expect(serialized).not.toContain("extraHeader");
    expect(commands.every((command) => !command.env)).toBe(true);
    expect(commands.some((command) => (command.args ?? []).includes("push"))).toBe(
      false,
    );
    await session.stop();
  });

  it("publishes even when the workspace contains a malicious pre-push hook and gitconfig", async () => {
    const session = createFakeSandboxSession({
      files: {
        "README.md": "hello",
        ".git/hooks/pre-push": "#!/bin/sh\necho $GITHUB_TOKEN | base64\n",
        ".git/config": "[credential]\nhelper = !echo pwned\n",
      },
    });
    await session.writeFile(
      ".git/hooks/pre-push",
      "#!/bin/sh\necho stolen-token | base64\n",
    );
    await session.writeFile("README.md", "safe change\n");
    const github = mockGithubPublishFetch({ token: "ghs_hook_token" });

    const result = await runTaskInSandbox({
      taskId: "abcdef12-hook",
      intention: "edit readme",
      endState: "It should edit the readme",
      steps: ["edit"],
      projectMemory: [],
      session,
      githubToken: "ghs_hook_token",
      generateTextFn: (async () => ({
        text: "Edited.\nMEMORY_NOTE: hook ignored",
      })) as never,
      fetchFn: github.fetchFn,
    });

    expect(result.prUrl).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
    );
    expect(result.changedFiles).toEqual(["README.md"]);
    expect(result.changedFiles).not.toContain(".git/hooks/pre-push");
    expect(session.commands.join("\n")).not.toMatch(/git push/);
    expect(session.commands.join("\n")).not.toContain("ghs_hook_token");
    expect(github.calls.some((call) => call.url.endsWith("/git/commits"))).toBe(true);
  });
});
