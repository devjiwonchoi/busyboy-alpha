import { describe, expect, it } from "vitest";
import { taskListGroup } from "@/lib/task-list-groups";

const projects = [{ id: "proj-1", name: "Launch site", kind: "project", repoFullName: "acme/site" }];
const workspaces = [
  {
    id: "ws-repo",
    name: "devjiwonchoi/busyboy-alpha",
    kind: "workspace",
    repoFullName: null,
  },
  { id: "ws-default", name: "default", kind: "workspace", repoFullName: null },
  { id: "ws-single", name: "Draft a note", kind: "workspace", repoFullName: null },
];

describe("task list groups", () => {
  it("keeps kind=project tasks in the project section", () => {
    expect(
      taskListGroup(
        { projectId: "proj-1", repoFullName: "acme/site", projectKind: "project" },
        projects,
        workspaces,
      ),
    ).toEqual({ key: "proj-1", name: "Launch site", projectId: "proj-1" });
  });

  it("groups a repo workspace under the short repo name", () => {
    expect(
      taskListGroup(
        {
          projectId: "ws-repo",
          repoFullName: null,
          projectKind: "workspace",
          projectName: "devjiwonchoi/busyboy-alpha",
        },
        projects,
        workspaces,
      ),
    ).toEqual({ key: "repo:devjiwonchoi/busyboy-alpha", name: "busyboy-alpha", projectId: null });
  });

  it("groups a task repo even when the workspace is default", () => {
    expect(
      taskListGroup(
        {
          projectId: "ws-default",
          repoFullName: "devjiwonchoi/busyboy-alpha",
          projectKind: "workspace",
          projectName: "default",
        },
        projects,
        workspaces,
      ).name,
    ).toBe("busyboy-alpha");
  });

  it("keeps default and repo-less workspaces in One-off tasks", () => {
    expect(
      taskListGroup(
        { projectId: "ws-default", projectKind: "workspace", projectName: "default" },
        projects,
        workspaces,
      ).name,
    ).toBe("One-off tasks");
    expect(
      taskListGroup(
        { projectId: "ws-single", projectKind: "workspace", projectName: "Draft a note" },
        projects,
        workspaces,
      ).name,
    ).toBe("One-off tasks");
  });
});
