import { describe, expect, it } from "vitest";
import {
  parseClaudeSession,
  parseCodexSession,
  resumeCommandFor,
  safeWorkspaceRelativePath,
} from "@/lib/runner/cli-session";

describe("CLI session capture", () => {
  it("reads a Claude stream-json session id and resume command", () => {
    const parsed = parseClaudeSession(
      [
        '{"type":"system","subtype":"init","session_id":"11111111-1111-4111-8111-111111111111"}',
        '{"type":"assistant","session_id":"11111111-1111-4111-8111-111111111111","message":{"role":"assistant","content":[{"type":"text","text":"done"}]}}',
        '{"type":"result","session_id":"11111111-1111-4111-8111-111111111111","result":"done"}',
      ].join("\n"),
    );
    expect(parsed.cliSessionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(parsed.output).toBe("done");
    expect(resumeCommandFor("claude", parsed.cliSessionId)).toBe(
      "claude --resume 11111111-1111-4111-8111-111111111111",
    );
  });

  it("reads a Codex thread id, commands, and file edits", () => {
    const parsed = parseCodexSession(
      [
        '{"type":"thread.started","thread_id":"22222222-2222-4222-8222-222222222222"}',
        '{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"ls","aggregated_output":"README.md","exit_code":0}}',
        '{"type":"item.completed","item":{"id":"item_2","type":"file_change","changes":[{"path":"LOCAL_RUNNER.md","kind":"update"}]}}',
        '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"codex finished"}}',
      ].join("\n"),
    );
    expect(parsed.cliSessionId).toBe("22222222-2222-4222-8222-222222222222");
    expect(parsed.thread.commands[0]).toEqual({
      command: "ls",
      output: "README.md",
      exitCode: 0,
    });
    expect(parsed.thread.fileEdits[0]).toEqual({
      path: "LOCAL_RUNNER.md",
      action: "update",
    });
    expect(resumeCommandFor("codex", parsed.cliSessionId)).toBe(
      "codex resume 22222222-2222-4222-8222-222222222222",
    );
  });

  it("rejects artifact paths that escape the workspace", () => {
    expect(safeWorkspaceRelativePath("screenshot-local.png")).toBe(
      "screenshot-local.png",
    );
    expect(safeWorkspaceRelativePath("out/shot.png")).toBe("out/shot.png");
    expect(safeWorkspaceRelativePath("../.busyboy/runner.json")).toBeNull();
    expect(safeWorkspaceRelativePath("/etc/passwd")).toBeNull();
    expect(safeWorkspaceRelativePath("foo/../../secret.txt")).toBeNull();
  });
});
