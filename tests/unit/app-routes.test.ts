import { describe, expect, it } from "vitest";
import { matchTaskRouteId, parseAppPath, taskHref } from "@/lib/app-routes";

describe("app routes", () => {
  it("maps chat, settings, usage, and task paths", () => {
    expect(parseAppPath("/")).toEqual({ view: "chat", taskRouteId: null });
    expect(parseAppPath("/settings")).toEqual({
      view: "settings",
      taskRouteId: null,
    });
    expect(parseAppPath("/usage")).toEqual({ view: "usage", taskRouteId: null });
    expect(parseAppPath("/tasks")).toEqual({ view: "tasks", taskRouteId: null });
    expect(parseAppPath("/tasks/8")).toEqual({
      view: "detail",
      taskRouteId: "8",
    });
    expect(parseAppPath("/tasks/%238")).toEqual({
      view: "detail",
      taskRouteId: "#8",
    });
  });

  it("builds #N-style task hrefs and matches refs or ids", () => {
    const tasks = [
      { id: "uuid-1", refNumber: 3 },
      { id: "uuid-2", refNumber: 8 },
    ];
    expect(taskHref(tasks[1]!)).toBe("/tasks/8");
    expect(matchTaskRouteId(tasks, "8")?.id).toBe("uuid-2");
    expect(matchTaskRouteId(tasks, "#8")?.id).toBe("uuid-2");
    expect(matchTaskRouteId(tasks, "uuid-1")?.id).toBe("uuid-1");
    expect(matchTaskRouteId(tasks, "99")).toBeNull();
  });
});
