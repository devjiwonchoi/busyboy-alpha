import { afterEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import {
  isTaskStatusQuery,
  taskStatusReply,
  tasksForStatusReply,
} from "@/lib/agent/task-status";

const PR_URL = "https://github.com/devjiwonchoi/busyboy-alpha/pull/22";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("task status replies", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("detects task and pull request status questions", () => {
    expect(isTaskStatusQuery("task status")).toBe(true);
    expect(isTaskStatusQuery("태스크 현황")).toBe(true);
    expect(isTaskStatusQuery("#8 진행 상황")).toBe(true);
    expect(isTaskStatusQuery("did that PR merge?")).toBe(true);
    expect(isTaskStatusQuery("is the pull request merged?")).toBe(true);
    expect(isTaskStatusQuery("그 PR 머지됐어?")).toBe(true);
    expect(isTaskStatusQuery("Write a launch checklist")).toBe(false);
    expect(isTaskStatusQuery("please merge the PR")).toBe(false);
  });

  it("rejects a long status probe without stalling the matcher", () => {
    const probe = `${"is pr ".repeat(1200)}!`;
    const bounded = `${"is pr ".repeat(80)}!`;
    const started = performance.now();
    expect(isTaskStatusQuery(probe)).toBe(false);
    expect(isTaskStatusQuery(bounded)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("prefers a targeted task and otherwise lists unfinished work", () => {
    const tasks = [
      { id: "a", refNumber: 1, intention: "One", status: "needs_you" },
      { id: "b", refNumber: 2, intention: "Two", status: "done" },
    ];
    expect(tasksForStatusReply(tasks, "b").map((task) => task.id)).toEqual(["b"]);
    expect(tasksForStatusReply(tasks).map((task) => task.id)).toEqual(["a"]);
  });

  it("reports the live GitHub pull request state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const href = String(url);
        if (href.endsWith("/pulls/22")) {
          return jsonResponse({
            state: "closed",
            merged: true,
            merged_at: "2026-12-30T00:00:00Z",
            title: "Docs",
            body: "Updated README",
            head: { sha: "a".repeat(40) },
          });
        }
        if (href.includes("/check-runs")) {
          return jsonResponse({ check_runs: [{ status: "completed", conclusion: "success" }] });
        }
        return jsonResponse({}, 404);
      }),
    );

    const reply = await taskStatusReply({
      userId: "tester",
      message: "task status",
      tasks: [
        {
          id: "task-1",
          refNumber: 8,
          intention: "Document GitHub App setup",
          status: "done",
        },
      ],
      history: [
        {
          role: "assistant",
          kind: "result",
          taskId: "task-1",
          content: `Opened a pull request.\n[PR #22](${PR_URL})`,
          payload: { prUrl: PR_URL },
        },
      ],
    });

    expect(reply).toContain("#8 Document GitHub App setup — Done");
    expect(reply).toContain("PR was merged.");
    expect(reply).toContain(PR_URL);
    expect(reply).not.toContain("PR is open.");
  });

  it("does not treat a GitHub lookup failure as closed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "nope" }, 503)),
    );

    const reply = await taskStatusReply({
      userId: "tester",
      message: "#8 status",
      targetTaskId: "task-1",
      tasks: [
        {
          id: "task-1",
          refNumber: 8,
          intention: "Document GitHub App setup",
          status: "done",
        },
      ],
      history: [
        {
          role: "assistant",
          kind: "result",
          taskId: "task-1",
          payload: { prUrl: PR_URL },
        },
      ],
    });

    expect(reply).toContain("Couldn’t verify the PR status on GitHub.");
    expect(reply).not.toContain("closed");
    expect(reply).not.toContain("merged");
  });
});
