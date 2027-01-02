import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { COST_INSPECTION_QUERIES } from "@/lib/cost-measurement";
import { getDb, resetDbForTests } from "@/lib/db/client";
import {
  appendAgentRunEvent,
  finishAgentRun,
  logGenerateTextResult,
  startAgentRun,
  withAgentRun,
} from "@/lib/work-log";

type QueryClient = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

async function queryRows(sqlText: string, params: unknown[] = []) {
  const db = await getDb();
  const client = (db as unknown as { $client: QueryClient }).$client;
  const result = await client.query(sqlText, params);
  return result.rows;
}

describe("agent work logs", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("persists a finished run with redacted prompt context and tool results", async () => {
    await withAgentRun(
      {
        userId: "tester",
        taskId: "task-1",
        role: "sandbox",
        attempt: 2,
        context: {
          prompt: "Use token sk-testsecretvalue and Bearer abc.def.ghi",
        },
      },
      async () => {
        await logGenerateTextResult(
          {
            text: "Edited README",
            finishReason: "stop",
            usage: { inputTokens: 11, outputTokens: 4 },
            steps: [
              {
                finishReason: "tool-calls",
                toolCalls: [{ toolName: "run_shell", input: { command: "echo hi" } }],
                toolResults: [{ toolName: "run_shell", output: "hi" }],
              },
            ],
          },
          { model: "openai/gpt-5", phase: "sandbox" },
        );
        return "ok";
      },
    );

    const runs = await queryRows(COST_INSPECTION_QUERIES.agentRuns, ["tester"]);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.status).toBe("completed");
    expect(runs[0]?.attempt).toBe(2);
    expect(JSON.stringify(runs[0]?.context)).not.toContain("sk-testsecretvalue");
    expect(JSON.stringify(runs[0]?.context)).toContain("[redacted]");

    const events = await queryRows(COST_INSPECTION_QUERIES.agentRunEvents, ["tester"]);
    expect(events.map((row) => row.kind)).toEqual(["model_call", "tool_calls"]);
    expect(JSON.stringify(events)).toContain("run_shell");
  });

  it("records a failed run when the work throws, and a logging miss does not throw", async () => {
    await expect(
      withAgentRun(
        { userId: "tester", taskId: "task-2", role: "worker" },
        async () => {
          throw new Error("sandbox timed out");
        },
      ),
    ).rejects.toThrow(/timed out/);

    const runs = await queryRows(COST_INSPECTION_QUERIES.agentRuns, ["tester"]);
    expect(runs[0]?.status).toBe("timeout");
    expect(String(runs[0]?.error)).toContain("sandbox timed out");

    const missing = await startAgentRun({ userId: "", role: "main" });
    expect(missing).toBeNull();
    await finishAgentRun({ runId: "missing", status: "failed", error: "nope" });
    await appendAgentRunEvent({ kind: "error", payload: { message: "ignored" } });
  });

  it("leaves a crashed run visible as still running", async () => {
    const runId = await startAgentRun({
      userId: "tester",
      taskId: "task-3",
      role: "main",
      context: { message: "hello" },
    });
    expect(runId).toBeTruthy();
    const runs = await queryRows(COST_INSPECTION_QUERIES.agentRuns, ["tester"]);
    expect(runs[0]?.status).toBe("running");
    expect(runs[0]?.finished_at).toBeNull();
  });
});
