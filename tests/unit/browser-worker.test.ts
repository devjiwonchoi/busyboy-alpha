import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";

describe("sandbox worker browser tools", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("lets a fake model open a page, screenshot it, and store the evidence", async () => {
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
    let generateCalls = 0;
    const result = await runTaskInSandbox({
      taskId: "abcdef12-3456",
      userId: "tester",
      intention: "verify the homepage",
      endState: "It should verify the homepage",
      steps: ["browse"],
      projectMemory: [],
      session,
      githubToken: "ghs_installation_token",
      fetchFn: github.fetchFn,
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
          browser_open: {
            execute: (input: { url: string }) => Promise<{ ok: boolean }>;
          };
          browser_click: {
            execute: (input: { selector: string }) => Promise<{ ok: boolean }>;
          };
          browser_read: {
            execute: (input: Record<string, never>) => Promise<{ text?: string }>;
          };
          browser_screenshot: {
            execute: (input: Record<string, never>) => Promise<{ ok: boolean; data?: string }>;
          };
        };
      }) => {
        generateCalls += 1;
        if (generateCalls === 1) {
          await tools.write_file.execute({
            path: "README.md",
            content: "verified",
          });
          const opened = await tools.browser_open.execute({
            url: "https://example.com/",
          });
          expect(opened.ok).toBe(true);
          await tools.browser_click.execute({ selector: "#verify-flow" });
          const page = await tools.browser_read.execute({});
          expect(page.text).toContain("verified");
          const shot = await tools.browser_screenshot.execute({});
          expect(shot.ok).toBe(true);
          expect(shot.data).toBeTruthy();
        }
        return { text: "Verified the homepage.\nMEMORY_NOTE: browser screenshot captured" };
      }) as never,
    });

    expect(result.screenshotAttachments).toHaveLength(1);
    expect(result.commandsRun.some((command) => command.startsWith("browser_open"))).toBe(true);
    expect(session.browserStops).toBe(1);
  });
});
