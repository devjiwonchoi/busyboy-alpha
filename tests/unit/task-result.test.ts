import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";
import {
  chatContainsWorkLog,
  chatLineCount,
  chatResultHasCommandLog,
  composeChatTaskResult,
  composeTaskDetailResult,
  detailResultHasCommands,
} from "@/lib/task-result";

const PR_URL = "https://github.com/devjiwonchoi/busyboy-alpha/pull/42";

function expectChatSafe(text: string) {
  expect(chatLineCount(text)).toBeLessThanOrEqual(3);
  expect(chatContainsWorkLog(text)).toBe(false);
  expect(text).not.toMatch(/README\.md|src\/lib\/|package\.json/);
  expect(text).not.toMatch(/\d+\s+files?\s+changed/i);
  expect(text).not.toMatch(/insertions?\(\+\)|deletions?\(-\)/i);
  expect(text).not.toMatch(/Commands run:|Diff stat:|Changed files:/i);
  expect(text).not.toMatch(/Sandbox run finished/i);
  expect(text).not.toMatch(/^#+\s/m);
}

describe("chat Result composer", () => {
  it("composes outcome, markdown PR link, and one next line from the struct", () => {
    const chat = composeChatTaskResult({
      outcome: "태스크 현황이 이제 PR의 실제 상태를 보여줘요.",
      prUrl: PR_URL,
      prState: "open",
      ciState: "passing",
      next: "Please review the pull request.",
    });

    expect(chat).toBe(
      [
        "태스크 현황이 이제 PR의 실제 상태를 보여줘요.",
        `[PR #42](${PR_URL})`,
        "Please review the pull request.",
      ].join("\n"),
    );
    expectChatSafe(chat);
  });

  it("never lets file paths, diff stats, or command logs through", () => {
    const chat = composeChatTaskResult({
      outcome: [
        "Updated README.md and src/lib/task-result.ts.",
        "8 files changed, 85 insertions(+), 9 deletions(-)",
        "Commands run: pnpm test",
      ].join("\n"),
      prUrl: PR_URL,
      prState: "open",
      ciState: "passing",
      next: "See src/lib/task-result.ts and run pnpm test",
      kind: "done",
    });

    expect(chat.startsWith("Opened a pull request with the requested change.")).toBe(
      true,
    );
    expect(chat).toContain(`[PR #42](${PR_URL})`);
    expectChatSafe(chat);
  });

  it("uses a neutral fallback when outcome generation fails", () => {
    const chat = composeChatTaskResult({
      outcome: "",
      prUrl: PR_URL,
      prState: "open",
      ciState: "pending",
      next: null,
      kind: "done",
    });
    expect(chat).toContain("Opened a pull request with the requested change.");
    expect(chat).toContain(`[PR #42](${PR_URL})`);
    expectChatSafe(chat);
  });

  it("says CI is failing and does not call the result done", () => {
    const chat = composeChatTaskResult({
      outcome: "The requested work is finished.",
      prUrl: PR_URL,
      prState: "open",
      ciState: "failing",
      next: "All done.",
      kind: "done",
    });
    expect(chat).toMatch(/CI is failing/i);
    expect(chat).not.toMatch(/\bdone\b/i);
    expectChatSafe(chat);
  });

  it("posts the full written deliverable for a non-repo task", () => {
    const chat = composeChatTaskResult({
      outcome: "The requested work is finished.",
      prUrl: null,
      prState: "none",
      ciState: "none",
      next: null,
      kind: "done",
      deliverable:
        "Packing list:\n- passport\n- charger\nSee [Example](https://example.com/pack).",
      sources: [{ title: "Example", url: "https://example.com/pack" }],
    });
    expect(chat).toContain("The requested work is finished.");
    expect(chat).toContain("passport");
    expect(chat).toContain("charger");
    expect(chat).toContain("[Example](https://example.com/pack)");
    expect(chatLineCount(chat)).toBeGreaterThan(3);
  });

  it("keeps commands, files, and diff stat on the task detail result", () => {
    const chat = composeChatTaskResult({
      outcome: "Opened a pull request with the requested change.",
      prUrl: PR_URL,
      prState: "open",
      ciState: "passing",
      next: "Please review the pull request.",
    });
    const detail = composeTaskDetailResult({
      chatResult: chat,
      narrative: "Updated the setup notes.",
      changedFiles: ["README.md"],
      diffStat: " README.md | 2 +-",
      commandsRun: ["git checkout -b busyboy/task", "pnpm test"],
    });

    expect(detail).toContain(chat);
    expect(detail).toContain("Changed files:");
    expect(detail).toContain("README.md");
    expect(detail).toContain("Diff stat:");
    expect(detail).toContain("Commands run:");
    expect(detail).toContain("pnpm test");
    expect(detailResultHasCommands(detail)).toBe(true);
    expect(chatResultHasCommandLog(chat)).toBe(false);
  });
});

describe("sandbox chat vs task detail results", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("posts the written note in chat for a mock non-repo task", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Write a weekend packing list",
      endState: "The packing list is delivered in chat",
      steps: ["Write the list"],
      priority: 1,
      status: "in_progress",
    });
    await runSubAgent("tester", task.id);
    const chat = (await db.listMessages()).find((row) => row.kind === "result");
    expect(chat?.content).toContain("The requested work is finished.");
    expect(chat?.content).toContain("Written result for Write a weekend packing list");
    expect(chat?.content).toContain("The packing list is delivered in chat");
    expect(chat?.content).toContain("The full note is in this chat message.");
  });

  it("posts a compact chat Result while task detail keeps the command log", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Document GitHub App env vars in README.md and open a PR",
      endState: "PR is open",
      steps: ["Edit README.md", "Open a pull request"],
      priority: 1,
      status: "in_progress",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const session = createFakeSandboxSession({
      files: { "README.md": "# busyboy-alpha\n" },
    });
    const github = mockGithubPublishFetch();

    const output = await runSubAgent("tester", task.id, {
      sandboxFactory: async () => session,
      githubToken: "ghs_installation_token",
      generateOutcomeFn: async () => ({
        outcome: "GitHub App setup is now documented for the team.",
      }),
      generateTextFn: (async ({
        tools,
      }: {
        tools: {
          run_shell: { execute: (input: { command: string }) => Promise<unknown> };
          write_file: {
            execute: (input: { path: string; content: string }) => Promise<unknown>;
          };
        };
      }) => {
        await tools.run_shell.execute({ command: "pnpm test" });
        await tools.write_file.execute({
          path: "README.md",
          content: "# busyboy-alpha\n\nGitHub App env vars\n",
        });
        return {
          text: [
            "Documented GitHub App setup in README.md.",
            "Verified with a long command transcript.",
            "MEMORY_NOTE: README lists GitHub App env vars",
          ].join("\n"),
        };
      }) as never,
      fetchFn: github.fetchFn,
    });

    const finished = await db.getTask(task.id);
    const chats = (await db.listMessages()).filter((row) => row.kind === "result");
    expect(chats.some((row) => row.content.includes("The pull request is open."))).toBe(true);
    const chat = chats.at(-1);
    expect(output).toBe(chat?.content);
    expect(chat?.content).toContain("The pull request is ready for review.");
    expect(chat?.content).toContain(`[PR #42](${PR_URL})`);
    expect(finished?.status).toBe("ready_for_review");
    expect(finished?.status).not.toBe("done");
    expectChatSafe(chat?.content ?? "");
    expect(finished?.result).toContain("Commands run:");
    expect(finished?.result).toContain("pnpm test");
    expect(finished?.result).toContain("Changed files:");
    expect(finished?.result).toContain("README.md");
    expect(finished?.result).toContain(PR_URL);
  });
});
