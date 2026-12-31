import { beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";

type RecordedCommand = {
  cmd: string;
  args?: string[];
  env?: Record<string, string>;
};

const recorded: RecordedCommand[] = [];
const created: Array<{
  source?: { username?: string; password?: string; url?: string };
  networkPolicy?: { allow?: Record<string, unknown> };
}> = [];

vi.mock("@vercel/sandbox", () => ({
  Sandbox: {
    create: vi.fn(async (opts: {
      source?: { username?: string; password?: string; url?: string };
      networkPolicy?: { allow?: Record<string, unknown> };
    }) => {
      created.push(opts);
      return {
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
          return {
            exitCode: 0,
            stdout: async () => "",
            stderr: async () => "",
          };
        },
        async writeFiles() {},
        async readFile() {
          return null;
        },
        async update() {},
        async stop() {},
      };
    }),
  },
}));

describe("sandbox session never receives GitHub credentials", () => {
  beforeEach(() => {
    recorded.length = 0;
    created.length = 0;
  });

  it("clones without a token and exposes no git push helper", async () => {
    const { createVercelSandboxSession } = await import("@/lib/agent/sandbox");
    const token = "ghs_installation_token_value";
    const session = await createVercelSandboxSession({
      repoUrl: "https://github.com/devjiwonchoi/busyboy-alpha.git",
      timeoutMs: 30_000,
      githubToken: token,
    });

    expect(created[0]?.source?.username).toBeUndefined();
    expect(created[0]?.source?.password).toBeUndefined();
    expect(created[0]?.networkPolicy?.allow).toBeDefined();
    expect(created[0]?.networkPolicy?.allow).not.toHaveProperty(
      "storage.googleapis.com",
    );
    expect(created[0]?.networkPolicy?.allow?.["registry.npmjs.org"]).toEqual([
      { match: { method: ["GET", "HEAD"] }, transform: [] },
      {
        response: {
          statusCode: 403,
          body: "blocked",
          contentType: "text/plain",
        },
      },
    ]);
    expect("runGitPush" in session).toBe(false);
    expect(JSON.stringify(created)).not.toContain(token);
    expect(JSON.stringify(recorded)).not.toContain(token);
    expect(recorded.every((command) => !command.env)).toBe(true);
    expect(recorded.some((command) => command.args?.includes("push"))).toBe(false);
    await session.stop();
  });
});
