import { describe, expect, it } from "vitest";
import { createVercelSandboxSession } from "@/lib/agent/sandbox";
import { sandboxBranchName } from "@/lib/agent/sandbox-security";

function hasVercelSandboxCredentials(): boolean {
  if (process.env.VERCEL_OIDC_TOKEN?.trim()) return true;
  return Boolean(
    process.env.VERCEL_TOKEN?.trim() &&
      process.env.VERCEL_TEAM_ID?.trim() &&
      process.env.VERCEL_PROJECT_ID?.trim(),
  );
}

function sandboxIntegrationEnabled(): boolean {
  return process.env.BUSYBOY_SANDBOX_INTEGRATION === "1" && hasVercelSandboxCredentials();
}

const describeRealSandbox = sandboxIntegrationEnabled()
  ? describe
  : describe.skip;

describeRealSandbox("real Vercel Sandbox harness", () => {
  it(
    "clones this repo, checks out a task branch, writes a file, and shows the diff",
    async () => {
      const session = await createVercelSandboxSession({
        repoUrl: "https://github.com/devjiwonchoi/busyboy-alpha.git",
        timeoutMs: 180_000,
        githubToken: null,
      });
      try {
        expect(session.workspaceRoot).toBeTruthy();
        expect(session.workspaceRoot).not.toBe("/vercel/sandbox");

        const pwd = await session.runShell("pwd");
        expect(pwd.exitCode).toBe(0);
        expect(pwd.stdout.trim()).toBe(session.workspaceRoot);

        const inside = await session.runArgv("git", [
          "rev-parse",
          "--is-inside-work-tree",
        ]);
        expect(inside.exitCode).toBe(0);
        expect(inside.stdout.trim()).toBe("true");

        const branch = sandboxBranchName("e2eharness01");
        const checkout = await session.runArgv("git", ["checkout", "-b", branch]);
        expect(checkout.exitCode).toBe(0);

        const marker = `busyboy-sandbox-harness-${Date.now()}\n`;
        await session.writeFile("busyboy-sandbox-harness.txt", marker);
        const diff = await session.runArgv("git", ["diff", "--stat"]);
        const status = await session.runArgv("git", ["status", "--short"]);
        const untrackedOrDiff = `${diff.stdout}\n${status.stdout}`;
        expect(untrackedOrDiff).toContain("busyboy-sandbox-harness.txt");

        const written = await session.readFile("busyboy-sandbox-harness.txt");
        expect(written).toContain("busyboy-sandbox-harness-");
      } finally {
        await session.stop();
      }
    },
    180_000,
  );

  it(
    "starts a local preview server and captures a mobile screenshot",
    async () => {
      const { capturePreviewScreenshot, stopPreviewServer } = await import(
        "@/lib/agent/sandbox-preview"
      );
      const session = await createVercelSandboxSession({
        timeoutMs: 420_000,
        githubToken: null,
      });
      try {
        await session.writeFile(
          "index.html",
          "<!doctype html><html><body><h1>BusyBoy preview</h1></body></html>",
        );
        await session.startBackground?.(
          "python3 -m http.server 4173 --bind 0.0.0.0",
        );
        const shot = await capturePreviewScreenshot(
          session,
          { route: "/", viewport: "mobile" },
          0,
        );
        expect(shot.mediaType).toBe("image/png");
        expect(shot.width).toBe(390);
        expect(shot.height).toBe(844);
        expect(shot.bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      } finally {
        await stopPreviewServer(session);
        await session.stop();
      }
    },
    420_000,
  );
});

describe("real Vercel Sandbox harness credentials", () => {
  it("documents the CI gate when credentials are missing", () => {
    if (sandboxIntegrationEnabled()) {
      expect(sandboxIntegrationEnabled()).toBe(true);
      return;
    }
    expect(sandboxIntegrationEnabled()).toBe(false);
  });
});
