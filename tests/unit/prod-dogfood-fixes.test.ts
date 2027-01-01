import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getProjects } from "@/app/api/projects/route";
import { GET as getTasks } from "@/app/api/tasks/route";
import { GET as getMessages } from "@/app/api/messages/route";
import {
  CLIENT_LIST_TIMEOUT_MS,
  friendlyClientError,
  isRetryableClientError,
} from "@/lib/client-api";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { plainTextFromMarkdown } from "@/lib/plain-text";
import { authedRequest } from "../helpers";

describe("production dogfood regressions", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("hydrates task files and project overview without per-row queries", async () => {
    const db = createScopedDb("tester");
    const project = await db.insertProject({
      name: "Batch Dock",
      kind: "project",
      status: "active",
    });
    await db.insertMilestone({
      projectId: project.id,
      title: "Ship the slice",
      completionCriterion: "The slice is ready.",
      sortOrder: 0,
    });
    await db.insertMemory({
      scope: "project",
      projectId: project.id,
      writer: "project",
      kind: "note",
      content: "Keep the overview cheap.",
    });
    const tasks = [];
    for (let index = 0; index < 12; index += 1) {
      const task = await db.insertTask({
        projectId: project.id,
        intention: `Task ${index}`,
        endState: "Done",
        steps: ["one"],
        status: "todo",
      });
      await db.insertAttachment({
        filename: `note-${index}.txt`,
        contentType: "text/plain",
        sizeBytes: 4,
        kind: "text",
        storageKey: `task-${task.id}`,
        taskId: task.id,
        purpose: "upload",
      });
      tasks.push(task);
    }

    const started = Date.now();
    const taskRes = await getTasks(authedRequest("http://localhost/api/tasks"));
    const projectRes = await getProjects(authedRequest("http://localhost/api/projects"));
    const messageRes = await getMessages(authedRequest("http://localhost/api/messages"));
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(taskRes.ok).toBe(true);
    expect(projectRes.ok).toBe(true);
    expect(messageRes.ok).toBe(true);

    const taskBody = (await taskRes.json()) as {
      tasks: Array<{ id: string; attachments: Array<{ filename: string }> }>;
    };
    expect(taskBody.tasks).toHaveLength(12);
    expect(taskBody.tasks.every((task) => task.attachments.length === 1)).toBe(true);

    const overview = (await projectRes.json()) as {
      projects: Array<{ name: string; memoryCount: number; milestones: unknown[] }>;
    };
    expect(overview.projects[0]?.name).toBe("Batch Dock");
    expect(overview.projects[0]?.memoryCount).toBe(1);
    expect(overview.projects[0]?.milestones).toHaveLength(1);
    expect(tasks).toHaveLength(12);
  });

  it("maps a client timeout to a retryable message", () => {
    const timeout = new Error("signal timed out");
    timeout.name = "TimeoutError";
    expect(friendlyClientError(timeout, "Could not load tasks.")).toBe(
      "Could not load tasks. The request timed out. Try again.",
    );
    expect(friendlyClientError(timeout, "Could not load tasks.")).not.toContain(
      "signal timed out",
    );
    expect(friendlyClientError(new TypeError("Failed to fetch"), "Could not load tasks.")).toBe(
      "Could not load tasks. Try again.",
    );
    expect(CLIENT_LIST_TIMEOUT_MS).toBeGreaterThan(12_000);
    expect(isRetryableClientError(timeout)).toBe(true);
    expect(isRetryableClientError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRetryableClientError(new Error("Could not load tasks."))).toBe(false);
  });

  it("strips markdown markers from plain-text labels", () => {
    expect(plainTextFromMarkdown("**Plan card — README**")).toBe("Plan card — README");
    expect(plainTextFromMarkdown("Use `pnpm dev` next")).toBe("Use pnpm dev next");
  });

  it("counts only tasks with an unanswered confirmation, not stale needs_you rows", async () => {
    const db = createScopedDb("tester");
    const stale = await db.insertTask({
      intention: "Stuck from last year",
      endState: "Done",
      steps: ["one"],
      status: "needs_you",
    });
    const waiting = await db.insertTask({
      intention: "Approve the live card",
      endState: "Done",
      steps: ["one"],
      status: "needs_you",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "Approve the live card",
      taskId: waiting.id,
      payload: { status: "needs_you" },
    });

    const overview = await getProjects(authedRequest("http://localhost/api/projects"));
    const body = (await overview.json()) as {
      needsYou: Array<{ taskId: string | null }>;
      stats: { needsYou: number };
    };
    expect(body.needsYou.map((item) => item.taskId)).toEqual([waiting.id]);
    expect(body.needsYou.some((item) => item.taskId === stale.id)).toBe(false);
    expect(body.stats.needsYou).toBe(1);
  });
});
