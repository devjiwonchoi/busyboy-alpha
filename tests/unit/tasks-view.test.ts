import { describe, expect, it } from "vitest";
import {
  isNeedsYouTask,
  listNeedsYouCount,
  parseTasksView,
  sortAllViewTasks,
  taskStateLabel,
} from "@/lib/tasks-view";

describe("tasks view", () => {
  it("defaults to projects and accepts all", () => {
    expect(parseTasksView(null)).toBe("projects");
    expect(parseTasksView("projects")).toBe("projects");
    expect(parseTasksView("all")).toBe("all");
    expect(parseTasksView("other")).toBe("projects");
  });

  it("sorts All view as Needs you, In progress, then Todo", () => {
    const rows = sortAllViewTasks([
      { id: "todo", status: "todo", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "done", status: "done", createdAt: "2026-01-01T00:00:01.000Z" },
      { id: "progress", status: "in_progress", createdAt: "2026-01-01T00:00:02.000Z" },
      { id: "review", status: "ready_for_review", createdAt: "2026-01-01T00:00:03.000Z" },
      { id: "needs", status: "needs_you", createdAt: "2026-01-01T00:00:04.000Z" },
    ]);
    expect(rows.map((row) => row.id)).toEqual([
      "review",
      "needs",
      "progress",
      "todo",
      "done",
    ]);
  });

  it("labels ready for review as Needs you", () => {
    expect(taskStateLabel("ready_for_review")).toBe("Needs you");
    expect(taskStateLabel("needs_you")).toBe("Needs you");
    expect(taskStateLabel("in_progress")).toBe("In progress");
    expect(taskStateLabel("todo")).toBe("Next");
  });

  it("counts Needs you from the same statuses the list labels", () => {
    expect(isNeedsYouTask("needs_you")).toBe(true);
    expect(isNeedsYouTask("ready_for_review")).toBe(true);
    expect(isNeedsYouTask("in_progress")).toBe(false);
    expect(
      listNeedsYouCount([
        { status: "needs_you" },
        { status: "ready_for_review" },
        { status: "in_progress" },
        { status: "todo" },
      ]),
    ).toBe(2);
  });
});
