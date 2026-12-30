import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runSubAgent } from "@/lib/agent/subagent";
import { createFakeSandboxSession, mockGithubPublishFetch } from "../fake-sandbox";
import {
  chatResultHasCommandLog,
  composeChatTaskResult,
  composeTaskDetailResult,
  detailResultHasCommands,
} from "@/lib/task-result";

describe("chat Result composer", () => {
  it("leads with the outcome, then the PR link, and omits command logs", () => {
    const url = "https://github.com/devjiwonchoi/busyboy-alpha/pull/42";
    const chat = composeChatTaskResult({
      narrative: [
        "Documented GitHub App setup in README.md.",
        "Then I ran a long verification transcript.",
        "Commands run:",
        "- pnpm test",
      ].join("\n"),
      fallbackOutcome: "Updated README.md.",
      prUrl: url,
      changedFiles: ["README.md"],
    });

    expect(chat.startsWith("Documented GitHub App setup in README.md.")).toBe(true);
    expect(chat).toContain(url);
    expect(chat).toContain("- README.md");
    expect(chat).not.toContain("Commands run:");
    expect(chat).not.toContain("pnpm test");
    expect(chat).not.toContain("long verification transcript");
    expect(chatResultHasCommandLog(chat)).toBe(false);
  });

  it("keeps commands and diff stat on the task detail result", () => {
    const chat = composeChatTaskResult({
      narrative: "Updated README.md.",
      fallbackOutcome: "Updated README.md.",
      prUrl: "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
      changedFiles: ["README.md"],
    });
    const detail = composeTaskDetailResult({
      chatResult: chat,
      narrative: "Updated README.md.",
      diffStat: " README.md | 2 +-",
      commandsRun: ["git checkout -b busyboy/task", "pnpm test"],
    });

    expect(detail).toContain(chat);
    expect(detail).toContain("Diff stat:");
    expect(detail).toContain("Commands run:");
    expect(detail).toContain("pnpm test");
    expect(detailResultHasCommands(detail)).toBe(true);
  });
});

describe("sandbox chat vs task detail results", () => {
  beforeEach(async () => {
    await resetDbForTests();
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
    const chat = (await db.listMessages()).find((row) => row.kind === "result");
    expect(output).toBe(chat?.content);
    expect(chat?.content.startsWith("Documented GitHub App setup in README.md.")).toBe(
      true,
    );
    expect(chat?.content).toContain(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
    );
    expect(chat?.content).toContain("- README.md");
    expect(chat?.content).not.toContain("Commands run:");
    expect(chat?.content).not.toContain("pnpm test");
    expect(chat?.content).not.toContain("Diff stat:");
    expect(finished?.result).toContain("Commands run:");
    expect(finished?.result).toContain("pnpm test");
    expect(finished?.result).toContain(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/42",
    );
  });
});
