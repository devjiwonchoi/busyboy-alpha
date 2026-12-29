import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import {
  githubCloneUrl,
  githubPullsApiUrl,
  isAllowedGithubPullUrl,
  extractGithubRepoFullName,
  parseGithubHttpsRepo,
  parseGithubRepoFullName,
  resolveSandboxPath,
  sandboxCloneWorkspaceRoot,
  sandboxBranchName,
  sanitizeGitText,
} from "@/lib/agent/sandbox-security";
import { getDefaultRepoUrl } from "@/lib/env";
import { redactSecrets } from "@/lib/format-error";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import type { SandboxSession } from "@/lib/agent/sandbox";
import { PUT as executeRoute } from "@/app/api/tasks/[id]/confirm/route";
import { GET as cleanupCron } from "@/app/api/cron/cleanup-temp-memory/route";
import { authedRequest } from "../helpers";

describe("sandbox path and repo guards", () => {
  it("keeps relative and in-root paths inside the cloned workspace", () => {
    const cloned = sandboxCloneWorkspaceRoot("/vercel", "busyboy-alpha");
    expect(cloned).toBe("/vercel/busyboy-alpha");
    expect(cloned).not.toBe("/vercel/sandbox");
    expect(resolveSandboxPath("README.md", cloned)).toBe(
      "/vercel/busyboy-alpha/README.md",
    );
    expect(resolveSandboxPath("/vercel/busyboy-alpha/src/app.ts", cloned)).toBe(
      "/vercel/busyboy-alpha/src/app.ts",
    );
  });

  it("rejects path traversal, null bytes, and absolute paths outside the workspace", () => {
    const cloned = sandboxCloneWorkspaceRoot("/vercel", "busyboy-alpha");
    expect(() => resolveSandboxPath("../etc/passwd", cloned)).toThrow(/cannot contain/);
    expect(() =>
      resolveSandboxPath("/vercel/busyboy-alpha/../../etc/passwd", cloned),
    ).toThrow(/cannot contain|inside/);
    expect(() => resolveSandboxPath("/etc/passwd", cloned)).toThrow(/inside/);
    expect(() => resolveSandboxPath("/vercel/sandbox/README.md", cloned)).toThrow(
      /inside/,
    );
    expect(() => resolveSandboxPath("foo\0bar", cloned)).toThrow(/null byte/);
  });

  it("accepts only strict https GitHub repo URLs", () => {
    expect(parseGithubHttpsRepo("https://github.com/devjiwonchoi/busyboy-alpha.git")).toEqual({
      owner: "devjiwonchoi",
      repo: "busyboy-alpha",
    });
    expect(githubCloneUrl({ owner: "devjiwonchoi", repo: "busyboy-alpha" })).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha.git",
    );
    expect(githubPullsApiUrl({ owner: "devjiwonchoi", repo: "busyboy-alpha" })).toBe(
      "https://api.github.com/repos/devjiwonchoi/busyboy-alpha/pulls",
    );
    expect(() => parseGithubHttpsRepo("http://github.com/devjiwonchoi/busyboy-alpha")).toThrow();
    expect(() => parseGithubHttpsRepo("https://evil.example/devjiwonchoi/busyboy-alpha")).toThrow();
    expect(() =>
      parseGithubHttpsRepo("https://github.com/devjiwonchoi/busyboy-alpha/extra"),
    ).toThrow();
    expect(() =>
      parseGithubHttpsRepo("https://x-access-token:ghp_secret@github.com/devjiwonchoi/busyboy-alpha.git"),
    ).toThrow();
    expect(parseGithubRepoFullName("acme/sensitive-app")).toEqual({
      owner: "acme",
      repo: "sensitive-app",
    });
    expect(
      extractGithubRepoFullName(
        "devjiwonchoi/busyboy-alpha 레포의 README.md에 GitHub App 환경변수를 문서화해줘",
      ),
    ).toBe("devjiwonchoi/busyboy-alpha");
    expect(
      extractGithubRepoFullName("please open a PR on https://github.com/acme/sensitive-app"),
    ).toBe("acme/sensitive-app");
    expect(() => parseGithubRepoFullName("acme/sensitive-app/extra")).toThrow(/owner\/repo/);
    expect(() => parseGithubRepoFullName("acme/../etc")).toThrow(/owner\/repo/);
  });

  it("rejects invalid branch names and sanitizes git text", () => {
    expect(sandboxBranchName("abc-123")).toBe("busyboy/task-abc123");
    expect(() => sanitizeGitText("\n\t")).toThrow(/empty/);
    expect(sanitizeGitText("BusyBoy: ship it\nnow")).toBe("BusyBoy: ship it now");
    expect(
      isAllowedGithubPullUrl("https://github.com/devjiwonchoi/busyboy-alpha/pull/12", {
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
      }),
    ).toBe(true);
    expect(
      isAllowedGithubPullUrl("https://evil.example/pull/12", {
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
      }),
    ).toBe(false);
  });

  it("falls back when BUSYBOY_DEFAULT_REPO is not a GitHub HTTPS URL", () => {
    const original = process.env.BUSYBOY_DEFAULT_REPO;
    process.env.BUSYBOY_DEFAULT_REPO = "https://evil.example/repo.git";
    expect(getDefaultRepoUrl()).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha.git",
    );
    if (original === undefined) delete process.env.BUSYBOY_DEFAULT_REPO;
    else process.env.BUSYBOY_DEFAULT_REPO = original;
  });
});

describe("secret redaction", () => {
  it("redacts GitHub tokens and bearer headers", () => {
    const redacted = redactSecrets(
      "token ghp_secretvalue123 github_pat_secretvalue123 Bearer abc.def AUTHORIZATION: basic eC1hY2Nlc3MtdG9rZW46Z2hwX3NlY3JldA== x-access-token:ghs_secretvalue",
    );
    expect(redacted).toContain("[redacted]");
    expect(redacted).not.toContain("ghp_secretvalue123");
    expect(redacted).not.toContain("github_pat_secretvalue123");
    expect(redacted).not.toContain("Bearer abc.def");
    expect(redacted).not.toContain("eC1hY2Nlc3MtdG9rZW46Z2hwX3NlY3JldA==");
    expect(redacted).not.toContain("x-access-token:ghs_secretvalue");
  });
});

describe("sandbox auth and ownership", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("does not execute another user's approved task", async () => {
    const alice = createScopedDb("alice");
    const task = await alice.insertTask({
      intention: "alice secret work",
      endState: "It should stay private",
      steps: ["do it"],
      priority: 1,
      status: "in_progress",
    });

    await expect(runSubAgent("bob", task.id)).rejects.toThrow(/Task not found/);
    expect((await alice.getTask(task.id))?.status).toBe("in_progress");
  });

  it("rejects unauthenticated sandbox execution through the confirm route", async () => {
    const response = await executeRoute(
      new Request("http://localhost/api/tasks/abc/confirm", { method: "PUT" }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(401);
  });

  it("rejects a cross-user confirm execute for a task the caller does not own", async () => {
    const alice = createScopedDb("tester");
    const task = await alice.insertTask({
      intention: "owned by tester",
      endState: "It should stay with tester",
      steps: ["one"],
      priority: 1,
      status: "in_progress",
    });
    const response = await executeRoute(
      authedRequest(`http://localhost/api/tasks/${task.id}/confirm`, {
        method: "PUT",
        userId: "other",
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(response.status).toBe(409);
    expect((await alice.getTask(task.id))?.status).toBe("in_progress");
  });

  it("rejects cron requests with a wrong secret using constant-time comparison", async () => {
    const denied = await cleanupCron(
      new Request("http://localhost/api/cron/cleanup-temp-memory", {
        headers: { authorization: "Bearer wrong-secret" },
      }),
    );
    expect(denied.status).toBe(401);

    const allowed = await cleanupCron(
      new Request("http://localhost/api/cron/cleanup-temp-memory", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(allowed.status).toBe(200);
  });
});

describe("sandbox PR secret handling", () => {
  it("pushes with an authenticated session method and never puts the token in a remote URL", async () => {
    const commands: string[] = [];
    const session: SandboxSession & {
      runGitPush: (input: {
        owner: string;
        repo: string;
        branch: string;
        token: string;
      }) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
    } = {
      async runShell(command) {
        commands.push(command);
        return { exitCode: 0, stdout: "", stderr: "" };
      },
      async runArgv(cmd, args) {
        const command = [cmd, ...args].join(" ");
        commands.push(command);
        if (command === "git status --short") {
          return { exitCode: 0, stdout: " M README.md\n", stderr: "" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
      async readFile() {
        return null;
      },
      async writeFile() {},
      async stop() {},
      async runGitPush(input) {
        commands.push(`auth-push ${input.owner}/${input.repo} ${input.branch}`);
        expect(input.token).toBe("ghp_secretvalue123");
        return { exitCode: 0, stdout: "ok", stderr: "" };
      },
    };

    const fetchCalls: string[] = [];
    const result = await runTaskInSandbox({
      taskId: "abcdef12-9999",
      intention: "edit readme",
      endState: "It should edit the readme",
      steps: ["edit"],
      projectMemory: [],
      session,
      githubToken: "ghp_secretvalue123",
      generateTextFn: (async () => ({
        text: "Edited.\nMEMORY_NOTE: readme updated",
      })) as never,
      fetchFn: (async (url) => {
        fetchCalls.push(String(url));
        return new Response(
          JSON.stringify({
            html_url: "https://github.com/devjiwonchoi/busyboy-alpha/pull/9",
          }),
          { status: 201 },
        );
      }) as typeof fetch,
    });

    expect(result.prUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha/pull/9");
    expect(fetchCalls).toEqual([
      "https://api.github.com/repos/devjiwonchoi/busyboy-alpha/pulls",
    ]);
    expect(commands.join("\n")).not.toContain("ghp_secretvalue123");
    expect(commands.join("\n")).not.toContain("x-access-token");
    expect(commands.some((command) => command.startsWith("auth-push"))).toBe(true);
  });

  it("rejects a non-GitHub repo URL before creating a sandbox session", async () => {
    await expect(
      runTaskInSandbox({
        taskId: "task-bad-repo",
        intention: "inspect",
        endState: "It should inspect",
        steps: ["look"],
        projectMemory: [],
        repoUrl: "https://evil.example/repo.git",
        githubToken: null,
        generateTextFn: (async () => ({ text: "nope" })) as never,
      }),
    ).rejects.toThrow(/github\.com/);
  });
});
