export type AppView =
  | "chat"
  | "tasks"
  | "detail"
  | "usage"
  | "settings"
  | "capabilities"
  | "memories"
  | "project"
  | "memory";

export type AppRoute = {
  view: AppView;
  taskRouteId: string | null;
  projectRouteId: string | null;
};

export { parseTasksView, type TasksView } from "@/lib/tasks-view";

export function parseAppPath(pathname: string): AppRoute {
  if (pathname === "/settings/capabilities") {
    return { view: "capabilities", taskRouteId: null, projectRouteId: null };
  }
  if (pathname === "/settings") {
    return { view: "settings", taskRouteId: null, projectRouteId: null };
  }
  if (pathname === "/usage") {
    return { view: "usage", taskRouteId: null, projectRouteId: null };
  }
  if (pathname === "/memory") {
    return { view: "memory", taskRouteId: null, projectRouteId: null };
  }
  if (pathname === "/memories") {
    return { view: "memories", taskRouteId: null, projectRouteId: null };
  }
  if (pathname === "/tasks" || pathname === "/projects") {
    return { view: "tasks", taskRouteId: null, projectRouteId: null };
  }
  const project = pathname.match(/^\/projects\/([^/]+)$/);
  if (project?.[1]) {
    return {
      view: "project",
      taskRouteId: null,
      projectRouteId: decodeURIComponent(project[1]),
    };
  }
  const detail = pathname.match(/^\/tasks\/([^/]+)$/);
  if (detail?.[1]) {
    return {
      view: "detail",
      taskRouteId: decodeURIComponent(detail[1]),
      projectRouteId: null,
    };
  }
  return { view: "chat", taskRouteId: null, projectRouteId: null };
}

export function taskHref(task: { id: string; refNumber?: number | null }): string {
  if (typeof task.refNumber === "number" && Number.isFinite(task.refNumber)) {
    return `/tasks/${task.refNumber}`;
  }
  return `/tasks/${task.id}`;
}

export function matchTaskRouteId<T extends { id: string; refNumber?: number | null }>(
  tasks: T[],
  routeId: string,
): T | null {
  const trimmed = routeId.trim();
  if (!trimmed) return null;
  const byId = tasks.find((task) => task.id === trimmed);
  if (byId) return byId;
  const refMatch = trimmed.match(/^#?(\d+)$/);
  if (!refMatch) return null;
  const refNumber = Number(refMatch[1]);
  return tasks.find((task) => task.refNumber === refNumber) ?? null;
}
