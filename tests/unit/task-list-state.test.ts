import { describe, expect, it } from "vitest";
import { TASK_STATUSES } from "@/lib/task-model";
import {
  TASK_LIST_STATES,
  TASK_LIST_STATUS_INPUTS,
  compareTaskListState,
  isDoneListState,
  taskListState,
} from "@/lib/task-list-state";

const STATUS_BUCKET: Record<(typeof TASK_LIST_STATUS_INPUTS)[number], ReturnType<typeof taskListState>> = {
  needs_you: "needs_you",
  in_progress: "in_progress",
  ready_for_review: "ready_for_review",
  todo: "todo",
  failed: "needs_you",
  done: "done",
  canceled: "canceled",
  pending_confirmation: "needs_you",
  editing: "needs_you",
  held: "todo",
  approved: "in_progress",
  running: "in_progress",
  completed: "done",
};

describe("task list state", () => {
  it("maps every current status value onto one of the list states", () => {
    for (const status of TASK_STATUSES) {
      const state = taskListState({ status });
      expect(TASK_LIST_STATES).toContain(state);
      expect(state).toBe(STATUS_BUCKET[status]);
    }
  });

  it("maps every legacy status value onto one of the list states", () => {
    for (const status of TASK_LIST_STATUS_INPUTS) {
      const state = taskListState({ status });
      expect(TASK_LIST_STATES).toContain(state);
      expect(state).toBe(STATUS_BUCKET[status]);
    }
  });

  it("keeps PR open, merged, and closed off the list state", () => {
    expect(taskListState({ status: "ready_for_review", prState: "open", prUrl: "https://github.com/example/repo/pull/1" })).toBe(
      "ready_for_review",
    );
    expect(taskListState({ status: "done", prState: "merged", prUrl: "https://github.com/example/repo/pull/1" })).toBe(
      "done",
    );
    expect(taskListState({ status: "canceled", prState: "closed", prUrl: "https://github.com/example/repo/pull/1" })).toBe(
      "canceled",
    );
    expect(taskListState({ status: "in_progress", prState: "closed", prUrl: "https://github.com/example/repo/pull/1" })).toBe(
      "in_progress",
    );
  });

  it("keeps a done task out of Done until every subtask and coding session is finished", () => {
    const parent = { id: "parent", status: "done", prUrl: "https://github.com/example/repo/pull/2", prState: "merged" };
    expect(
      taskListState(parent, [
        { id: "child", parentTaskId: "parent", status: "in_progress" },
      ]),
    ).toBe("in_progress");
    expect(
      taskListState(parent, [
        {
          id: "child",
          parentTaskId: "parent",
          status: "done",
          prUrl: "https://github.com/example/repo/pull/3",
          prState: "open",
        },
      ]),
    ).toBe("in_progress");
    expect(
      taskListState(
        { id: "parent", status: "done", prUrl: "https://github.com/example/repo/pull/2", prState: "open" },
        [{ id: "child", parentTaskId: "parent", status: "done" }],
      ),
    ).toBe("in_progress");
    expect(
      taskListState({
        id: "parent",
        status: "done",
        stepProgress: [{ status: "done" }, { status: "pending" }],
      }),
    ).toBe("in_progress");
    expect(
      taskListState({
        id: "parent",
        status: "done",
        codingSessions: [
          {
            id: "code2",
            text: "Document test commands",
            prUrl: "https://github.com/example/busyboy-alpha/pull/166",
            prState: "open",
          },
        ],
      }),
    ).toBe("in_progress");
    expect(
      taskListState(parent, [
        { id: "child", parentTaskId: "parent", status: "canceled" },
        {
          id: "child-2",
          parentTaskId: "parent",
          status: "done",
          prUrl: "https://github.com/example/repo/pull/4",
          prState: "merged",
        },
      ]),
    ).toBe("done");
  });

  it("keeps a canceled task in the Done group even when work is unfinished", () => {
    expect(
      taskListState({
        status: "canceled",
        prUrl: "https://github.com/example/repo/pull/5",
        prState: "open",
        stepProgress: [{ status: "pending" }],
      }),
    ).toBe("canceled");
    expect(isDoneListState("canceled")).toBe(true);
    expect(isDoneListState("done")).toBe(true);
    expect(isDoneListState("todo")).toBe(false);
  });

  it("treats not-yet-started tasks as Todo and unknown values as Todo", () => {
    expect(taskListState({ status: "queued" })).toBe("todo");
    expect(taskListState({ status: "" })).toBe("todo");
    expect(taskListState({ status: "todo" })).toBe("todo");
    expect(taskListState({ status: "held" })).toBe("todo");
  });

  it("orders a project as Needs you, In progress, Ready for review, Todo, then Done", () => {
    const rows = [
      { id: "canceled", status: "canceled", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "todo", status: "todo", createdAt: "2026-01-01T00:00:01.000Z" },
      { id: "merged", status: "done", prState: "merged", prUrl: "https://github.com/example/repo/pull/1", createdAt: "2026-01-01T00:00:02.000Z" },
      { id: "review", status: "ready_for_review", createdAt: "2026-01-01T00:00:03.000Z" },
      { id: "complete", status: "done", createdAt: "2026-01-01T00:00:04.000Z" },
      { id: "progress", status: "in_progress", createdAt: "2026-01-01T00:00:05.000Z" },
      { id: "closed", status: "canceled", prState: "closed", createdAt: "2026-01-01T00:00:06.000Z" },
      { id: "needs", status: "failed", createdAt: "2026-01-01T00:00:07.000Z" },
    ].sort(compareTaskListState);
    expect(rows.map((row) => row.id)).toEqual([
      "needs",
      "progress",
      "review",
      "todo",
      "merged",
      "complete",
      "canceled",
      "closed",
    ]);
    expect(rows.filter((row) => isDoneListState(taskListState(row))).map((row) => row.id)).toEqual([
      "merged",
      "complete",
      "canceled",
      "closed",
    ]);
  });
});
