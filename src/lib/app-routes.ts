export type AppView =
  | "chat"
  | "tasks"
  | "detail"
  | "check"
  | "session"
  | "usage"
  | "settings"
  | "password"
  | "key"
  | "capabilities"
  | "memories"
  | "project"
  | "memory";

export type AppRoute = {
  view: AppView;
  taskRouteId: string | null;
  projectRouteId: string | null;
  checkRouteId: string | null;
  stepRouteId: string | null;
};

export { parseTasksView, type TasksView } from "@/lib/tasks-view";

function route(
  view: AppView,
  extras: Partial<Omit<AppRoute, "view">> = {},
): AppRoute {
  return {
    view,
    taskRouteId: extras.taskRouteId ?? null,
    projectRouteId: extras.projectRouteId ?? null,
    checkRouteId: extras.checkRouteId ?? null,
    stepRouteId: extras.stepRouteId ?? null,
  };
}

export function parseAppPath(pathname: string): AppRoute {
  if (pathname === "/settings/capabilities") {
    return route("capabilities");
  }
  if (pathname === "/settings/key") {
    return route("key");
  }
  if (pathname === "/settings/password") {
    return route("password");
  }
  if (pathname === "/settings") {
    return route("settings");
  }
  if (pathname === "/usage") {
    return route("usage");
  }
  if (pathname === "/memory" || pathname === "/memories") {
    return route("memory");
  }
  if (pathname === "/tasks" || pathname === "/projects") {
    return route("tasks");
  }
  const project = pathname.match(/^\/projects\/([^/]+)$/);
  if (project?.[1]) {
    return route("project", { projectRouteId: decodeURIComponent(project[1]) });
  }
  const check = pathname.match(/^\/tasks\/([^/]+)\/checks\/([^/]+)$/);
  if (check?.[1] && check[2]) {
    return route("check", {
      taskRouteId: decodeURIComponent(check[1]),
      checkRouteId: decodeURIComponent(check[2]),
    });
  }
  const step = pathname.match(/^\/tasks\/([^/]+)\/steps\/([^/]+)$/);
  if (step?.[1] && step[2]) {
    return route("session", {
      taskRouteId: decodeURIComponent(step[1]),
      stepRouteId: decodeURIComponent(step[2]),
    });
  }
  const detail = pathname.match(/^\/tasks\/([^/]+)$/);
  if (detail?.[1]) {
    return route("detail", { taskRouteId: decodeURIComponent(detail[1]) });
  }
  return route("chat");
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
