import { describe, expect, it } from "vitest";
import {
  SANDBOX_DEFAULT_CWD,
  sandboxCloneWorkspaceRoot,
} from "@/lib/agent/sandbox-security";
import { resolveSandboxWorkspaceRoot } from "@/lib/agent/sandbox";

function fakeSandbox(opts: {
  cwd: string;
  gitDirs: string[];
}) {
  return {
    cwd: opts.cwd,
    async runCommand(input: { args?: string[] }) {
      const directory = input.args?.[1] ?? "";
      const ok = opts.gitDirs.includes(directory);
      return {
        exitCode: ok ? 0 : 1,
        stdout: async () => (ok ? "true\n" : ""),
      };
    },
  };
}

describe("sandbox clone working directory", () => {
  it("maps a git source clone to sandbox.cwd/<repo>, not /vercel/sandbox", () => {
    expect(SANDBOX_DEFAULT_CWD).toBe("/vercel");
    expect(sandboxCloneWorkspaceRoot("/vercel", "busyboy-alpha")).toBe(
      "/vercel/busyboy-alpha",
    );
    expect(sandboxCloneWorkspaceRoot("/vercel/sandbox", "busyboy-alpha")).toBe(
      "/vercel/sandbox/busyboy-alpha",
    );
    expect(sandboxCloneWorkspaceRoot("/vercel", "busyboy-alpha")).not.toBe(
      "/vercel/sandbox",
    );
  });

  it("uses the nested clone directory when that path is a git checkout", async () => {
    const root = await resolveSandboxWorkspaceRoot(
      fakeSandbox({
        cwd: "/vercel",
        gitDirs: ["/vercel/busyboy-alpha"],
      }) as never,
      "busyboy-alpha",
    );
    expect(root).toBe("/vercel/busyboy-alpha");
  });

  it("falls back to sandbox.cwd when the repo was cloned into the default cwd", async () => {
    const root = await resolveSandboxWorkspaceRoot(
      fakeSandbox({
        cwd: "/vercel",
        gitDirs: ["/vercel"],
      }) as never,
      "busyboy-alpha",
    );
    expect(root).toBe("/vercel");
  });

  it("refuses to pick a missing /vercel/sandbox working directory", async () => {
    await expect(
      resolveSandboxWorkspaceRoot(
        fakeSandbox({
          cwd: "/vercel",
          gitDirs: [],
        }) as never,
        "busyboy-alpha",
      ),
    ).rejects.toThrow(/\/vercel\/busyboy-alpha or \/vercel/);
  });
});
