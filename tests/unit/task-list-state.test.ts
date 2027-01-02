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
  todo: "in_progress",
  failed: "needs_you",
  done: "done",
  canceled: "done",
  pending_confirmation: "needs_you",
  editing: "needs_you",
  held: "in_progress",
  approved: "in_progress",
  running: "in_progress",
  completed: "done",
};

describe("task list state", () => {
  it("maps every current status value onto one of the four list states", () => {
    for (const status of TASK_STATUSES) {
      const state = taskListState({ status });
      expect(TASK_LIST_STATES).toContain(state);
      expect(state).toBe(STATUS_BUCKET[status]);
    }
  });

  it("maps every legacy status value onto one of the four list states", () => {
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
      "done",
    );
    expect(taskListState({ status: "in_progress", prState: "closed", prUrl: "https://github.com/example/repo/pull/1" })).toBe(
      "in_progress",
    );
  });

  it("keeps a task out of Done until every subtask and coding session is finished", () => {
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

  it("treats unknown and not-yet-started status values as In progress", () => {
    expect(taskListState({ status: "queued" })).toBe("in_progress");
    expect(taskListState({ status: "" })).toBe("in_progress");
    expect(taskListState({ status: "todo" })).toBe("in_progress");
  });

  it("orders a project as Needs you, In progress, Ready for review, then Done", () => {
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
      "todo",
      "progress",
      "review",
      "canceled",
      "merged",
      "complete",
      "closed",
    ]);
    expect(rows.filter((row) => isDoneListState(taskListState(row))).map((row) => row.id)).toEqual([
      "canceled",
      "merged",
      "complete",
      "closed",
    ]);
  });
});
