import { describe, expect, it } from "vitest";
import {
  activeTaskCount,
  compareTasks,
  matchTaskByRef,
  needsYouTaskCount,
  normalizePriority,
  normalizeStatus,
  parseTaskRefs,
  resolveTargetTaskId,
  sortTasks,
  visibleListTasks,
  workingTaskCount,
} from "@/lib/task-model";

describe("task model", () => {
  it("maps legacy statuses and priorities onto the 5-state model", () => {
    expect(normalizeStatus("pending_confirmation")).toBe("needs_you");
    expect(normalizeStatus("editing")).toBe("needs_you");
    expect(normalizeStatus("held")).toBe("todo");
    expect(normalizeStatus("approved")).toBe("in_progress");
    expect(normalizeStatus("running")).toBe("in_progress");
    expect(normalizeStatus("completed")).toBe("done");
    expect(normalizeStatus("failed")).toBe("canceled");
    expect(normalizePriority(1)).toBe("urgent");
    expect(normalizePriority(2)).toBe("high");
    expect(normalizePriority("medium")).toBe("medium");
  });

  it("sorts by status then priority", () => {
    const sorted = sortTasks([
      { id: "d", status: "done", priority: "urgent" },
      { id: "t", status: "todo", priority: "low" },
      { id: "n2", status: "needs_you", priority: "low" },
      { id: "n1", status: "needs_you", priority: "urgent" },
      { id: "p", status: "in_progress", priority: "medium" },
      { id: "c", status: "canceled", priority: "none" },
    ]);
    expect(sorted.map((row) => row.id)).toEqual(["n1", "n2", "p", "t", "d", "c"]);
    expect(
      compareTasks(
        { status: "todo", priority: "high" },
        { status: "todo", priority: "none" },
      ),
    ).toBeLessThan(0);
  });

  it("matches #N references and hides blocked todo children", () => {
    expect(parseTaskRefs("look at #8 and #2")).toEqual([8, 2]);
    const tasks = [
      { id: "a", refNumber: 1, status: "needs_you", parentTaskId: null },
      { id: "b", refNumber: 2, status: "todo", parentTaskId: "a" },
      { id: "c", refNumber: 3, status: "done", parentTaskId: null },
    ];
    expect(matchTaskByRef("please update #2", tasks)?.id).toBe("b");
    expect(resolveTargetTaskId("#2", tasks)).toBe("b");
    expect(visibleListTasks(tasks, false).map((row) => row.id)).toEqual(["a"]);
    expect(workingTaskCount(tasks)).toBe(1);
  });

  it("counts active and needs-you tasks separately without changing the working total", () => {
    const tasks = ["in_progress", "running", "pending_confirmation", "todo", "done", "canceled"]
      .map((status) => ({ status }));

    expect(activeTaskCount(tasks)).toBe(2);
    expect(needsYouTaskCount(tasks)).toBe(1);
    expect(workingTaskCount(tasks)).toBe(3);
  });
});
