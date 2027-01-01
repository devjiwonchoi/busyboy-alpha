import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { verifyPullRequestPreview } from "@/lib/agent/verify-preview";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";

describe("preview verification sandbox", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("keeps browser tools off the worker and leaves the worker network policy alone", async () => {
    const session = createFakeSandboxSession({
      files: { "README.md": "hello world" },
    });
    const github = mockGithubPublishFetch();
    await createScopedDb("tester").insertTask({
      id: "abcdef12-3456",
      intention: "verify the homepage",
      endState: "It should verify the homepage",
      steps: ["browse"],
      status: "in_progress",
    });
    await runTaskInSandbox({
      taskId: "abcdef12-3456",
      userId: "tester",
      intention: "verify the homepage",
      endState: "It should verify the homepage",
      steps: ["browse"],
      projectMemory: ["private memory"],
      session,
      githubToken: "ghs_installation_token",
      fetchFn: github.fetchFn,
      generateTextFn: (async ({ tools }: { tools: Record<string, unknown> }) => {
        expect(tools).not.toHaveProperty("browser_open");
        expect(tools).not.toHaveProperty("browser_click");
        expect(tools).not.toHaveProperty("browser_type");
        return { text: "Updated the homepage.\nMEMORY_NOTE: worker stayed private" };
      }) as never,
    });
    expect(session.networkPolicies).toEqual(["worker"]);
    expect(session.commands.some((command) => command.includes("browser-server"))).toBe(false);

    const verifySession = createFakeSandboxSession({ files: {} });
    const workerPolicies = [...session.networkPolicies];
    await verifyPullRequestPreview({
      userId: "tester",
      taskId: "abcdef12-3456",
      intention: "verify the homepage",
      endState: "It should verify the homepage",
      prUrl: "https://github.com/acme/app/pull/1",
      headSha: "abc123",
      repoUrl: "https://github.com/acme/app.git",
      githubToken: null,
      githubReadToken: null,
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/deployments?")) {
          return Response.json([{ id: 7, environment: "Preview" }]);
        }
        if (url.includes("/deployments/7/statuses")) {
          return Response.json([
            {
              state: "success",
              environment_url: "https://busyboy-preview.vercel.app/",
            },
          ]);
        }
        return new Response("missing", { status: 404 });
      }) as typeof fetch,
      sandboxFactory: async () => verifySession,
      generateTextFn: (async () => ({ text: "VERIFIED homepage" })) as never,
    });
    expect(session.networkPolicies).toEqual(workerPolicies);
    expect(verifySession.networkPolicies).toEqual([
      "preview:https://busyboy-preview.vercel.app/",
    ]);
  });

  it("verifies the preview in a separate sandbox and stores a screenshot", async () => {
    const worker = createFakeSandboxSession({ files: { "README.md": "hello" } });
    const verifySession = createFakeSandboxSession({ files: {} });
    await createScopedDb("tester").insertTask({
      id: "abcdef12-9999",
      intention: "verify preview",
      endState: "The /flow page works",
      steps: ["verify"],
      status: "in_progress",
    });
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/deployments?")) {
        return Response.json([{ id: 7, environment: "Preview" }]);
      }
      if (url.includes("/deployments/7/statuses")) {
        return Response.json([
          {
            state: "success",
            environment_url: "https://busyboy-preview.vercel.app/",
          },
        ]);
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    const verified = await verifyPullRequestPreview({
      userId: "tester",
      taskId: "abcdef12-9999",
      intention: "verify preview",
      endState: "The /flow page works",
      prUrl: "https://github.com/acme/app/pull/1",
      headSha: "abc123",
      repoUrl: "https://github.com/acme/app.git",
      githubToken: null,
      githubReadToken: null,
      fetchFn,
      sandboxFactory: async (opts) => {
        expect(opts.repoUrl).toBeUndefined();
        return verifySession;
      },
      generateTextFn: (async ({
        tools,
        prompt,
      }: {
        tools: {
          browser_open: { execute: (input: { path: string }) => Promise<{ ok: boolean }> };
          browser_click: { execute: (input: { selector: string }) => Promise<unknown> };
          browser_screenshot: { execute: (input: Record<string, never>) => Promise<{ ok: boolean }> };
        };
        prompt: string;
      }) => {
        expect(prompt).toContain("https://busyboy-preview.vercel.app/");
        expect(prompt).toContain("/flow");
        expect(prompt).not.toContain("private memory");
        const opened = await tools.browser_open.execute({ path: "/flow" });
        expect(opened.ok).toBe(true);
        await tools.browser_click.execute({ selector: "#verify-flow" });
        const shot = await tools.browser_screenshot.execute({});
        expect(shot.ok).toBe(true);
        return { text: "VERIFIED preview flow" };
      }) as never,
    });

    expect(verified.ok).toBe(true);
    expect(verified.screenshotAttachments).toHaveLength(1);
    expect(verifySession.networkPolicies).toEqual([
      "preview:https://busyboy-preview.vercel.app/",
    ]);
    expect(worker.networkPolicies).toEqual([]);
    expect(verifySession.browserUrl).toContain("busyboy-preview.vercel.app");
  });

  it("skips browsing when the sandbox is disabled", async () => {
    const verified = await verifyPullRequestPreview({
      userId: "tester",
      taskId: "abcdef12-9999",
      intention: "verify preview",
      endState: "done",
      prUrl: "https://github.com/acme/app/pull/1",
      headSha: "abc123",
      repoUrl: "https://github.com/acme/app.git",
      githubToken: null,
      githubReadToken: null,
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/deployments?")) {
          return Response.json([{ id: 7 }]);
        }
        if (url.includes("/deployments/7/statuses")) {
          return Response.json([
            { state: "success", environment_url: "https://busyboy-preview.vercel.app/" },
          ]);
        }
        return new Response("missing", { status: 404 });
      }) as typeof fetch,
    });
    expect(verified.note).toMatch(/isolated sandbox/);
    expect(verified.screenshots).toEqual([]);
  });
});
