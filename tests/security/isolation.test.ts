import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { GET as getTasks } from "@/app/api/tasks/route";
import { POST as postNeedsYouAction } from "@/app/api/tasks/[id]/needs-you-action/route";
import { POST as cancelTask } from "@/app/api/tasks/[id]/cancel/route";
import { DELETE as deleteTask } from "@/app/api/tasks/[id]/route";
import { GET as getUsage } from "@/app/api/usage/route";
import { GET as getConnectors } from "@/app/api/connectors/route";
import { GET as getProjects } from "@/app/api/projects/route";
import { GET as getProject } from "@/app/api/projects/[id]/route";
import { GET as getMemories } from "@/app/api/memories/route";
import { DELETE as deleteMemory } from "@/app/api/memories/[id]/route";
import { POST as confirmPlan } from "@/app/api/projects/plans/[id]/confirm/route";
import {
  GET as getProjectMessages,
  POST as postProjectMessage,
} from "@/app/api/projects/[id]/messages/route";
import { encryptSecret } from "@/lib/settings-crypto";
import { recordUsage } from "@/lib/usage";
import { authedRequest } from "../helpers";

describe("cross-user isolation", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("requires userId", () => {
    expect(() => createScopedDb("")).toThrow(/userId/);
  });

  it("never returns another user's tasks", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.insertTask({
      intention: "alice goal",
      endState: "It should finish alice goal",
      steps: ["do it"],
      priority: 1,
      status: "needs_you",
    });
    await bob.insertTask({
      intention: "bob goal",
      endState: "It should finish bob goal",
      steps: ["do it"],
      priority: 1,
      status: "needs_you",
    });

    const aliceTasks = await alice.listTasks();
    const bobTasks = await bob.listTasks();
    expect(aliceTasks).toHaveLength(1);
    expect(bobTasks).toHaveLength(1);
    expect(aliceTasks[0]?.intention).toBe("alice goal");
    expect(await alice.getTask(bobTasks[0]!.id)).toBeNull();

    const response = await getTasks(
      authedRequest("http://localhost/api/tasks", { userId: "alice" }),
    );
    const body = (await response.json()) as { tasks: { intention: string }[] };
    expect(body.tasks.map((task) => task.intention)).toEqual(["alice goal"]);

    await alice.updateTask(aliceTasks[0]!.id, {
      needsYouAction: {
        label: "Approve a smaller scope",
        kind: "approve_scope",
        payload: {},
        reason: "Automatic recovery ran out of attempts.",
        attempts: [],
      },
    });
    const stolen = await postNeedsYouAction(
      authedRequest(`http://localhost/api/tasks/${aliceTasks[0]!.id}/needs-you-action`, {
        method: "POST",
        userId: "bob",
      }),
      { params: Promise.resolve({ id: aliceTasks[0]!.id }) },
    );
    expect(stolen.status).toBe(404);
    expect((await alice.getTask(aliceTasks[0]!.id))?.status).toBe("needs_you");

    const stolenCancel = await cancelTask(
      authedRequest(`http://localhost/api/tasks/${aliceTasks[0]!.id}/cancel`, {
        method: "POST",
        userId: "bob",
      }),
      { params: Promise.resolve({ id: aliceTasks[0]!.id }) },
    );
    const stolenDelete = await deleteTask(
      authedRequest(`http://localhost/api/tasks/${aliceTasks[0]!.id}`, {
        method: "DELETE",
        userId: "bob",
      }),
      { params: Promise.resolve({ id: aliceTasks[0]!.id }) },
    );
    expect(stolenCancel.status).toBe(404);
    expect(stolenDelete.status).toBe(404);
    expect((await alice.getTask(aliceTasks[0]!.id))?.status).toBe("needs_you");
    expect((await alice.getTask(aliceTasks[0]!.id))?.deletedAt).toBeFalsy();
  });

  it("never returns another user's usage", async () => {
    await recordUsage({
      userId: "alice",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 0.002,
    });
    await recordUsage({
      userId: "bob",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 50,
      outputTokens: 10,
      costUsd: 0.02,
    });

    const response = await getUsage(
      authedRequest("http://localhost/api/usage", { userId: "alice" }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      allTime: { calls: number; costUsd: number };
    };
    expect(body.allTime.calls).toBe(1);
    expect(body.allTime.costUsd).toBeCloseTo(0.002, 10);
  });

  it("never returns another user's GitHub installations", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.upsertGithubInstallation({
      installationId: "11",
      accountLogin: "alice-org",
      accountType: "Organization",
    });
    await bob.upsertGithubInstallation({
      installationId: "22",
      accountLogin: "bob-org",
      accountType: "Organization",
    });

    expect((await alice.listGithubInstallations()).map((row) => row.installationId)).toEqual([
      "11",
    ]);
    expect(await alice.getGithubInstallation("22")).toBeNull();
    expect(await bob.deleteGithubInstallation("11")).toBe(false);
    expect(await alice.getGithubInstallation("11")).not.toBeNull();
  });

  it("never returns another user's connector accounts or tokens", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "alice-workspace",
      accessTokenEnc: encryptSecret("alice-secret-token"),
    });
    await bob.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "bob-workspace",
      accessTokenEnc: encryptSecret("bob-secret-token"),
    });

    const response = await getConnectors(
      authedRequest("http://localhost/api/connectors", { userId: "alice" }),
    );
    const body = (await response.json()) as {
      connectors: Array<{ id: string; accountName: string | null }>;
    };
    const serialized = JSON.stringify(body);
    expect(serialized).toContain("alice-workspace");
    expect(serialized).not.toContain("bob-workspace");
    expect(serialized).not.toContain("alice-secret-token");
    expect(serialized).not.toContain("bob-secret-token");
    expect(await bob.getConnectorConnection("slack")).toBeNull();
  });

  it("never returns another user's projects, plans, threads, or memories", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    const project = await alice.insertProject({
      name: "Alice Dock",
      kind: "project",
      status: "planning",
    });
    const plan = await alice.insertProjectPlan({
      projectId: project.id,
      goal: "Ship Alice Dock",
      completionCriterion: "Alice Dock is live",
      milestones: [
        {
          title: "Connect",
          completionCriterion: "Connected",
          tasks: [
            {
              key: "t1",
              intention: "Connect Alice Dock",
              endState: "Connected",
              steps: ["connect"],
            },
          ],
        },
      ],
    });
    await alice.insertMessage({
      role: "user",
      kind: "user",
      content: "Alice project thread",
      projectId: project.id,
      thread: "project",
    });
    const memory = await alice.insertMemory({
      scope: "project",
      projectId: project.id,
      writer: "project",
      kind: "note",
      content: "Alice only memory",
    });

    expect(await bob.getProject(project.id)).toBeNull();
    expect(await bob.getProjectPlan(plan.id)).toBeNull();
    expect(await bob.getMemory(memory.id)).toBeNull();
    expect(await bob.listProjectMessages(project.id)).toHaveLength(0);

    const projects = await getProjects(
      authedRequest("http://localhost/api/projects", { userId: "bob" }),
    );
    expect(((await projects.json()) as { projects: unknown[] }).projects).toHaveLength(0);

    const detail = await getProject(
      authedRequest(`http://localhost/api/projects/${project.id}`, { userId: "bob" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    expect(detail.status).toBe(404);

    const memories = await getMemories(
      authedRequest("http://localhost/api/memories", { userId: "bob" }),
    );
    const memoryBody = (await memories.json()) as { memories: Array<{ content: string }> };
    expect(memoryBody.memories.some((row) => row.content.includes("Alice only memory"))).toBe(
      false,
    );

    const deleted = await deleteMemory(
      authedRequest(`http://localhost/api/memories/${memory.id}`, {
        method: "DELETE",
        userId: "bob",
      }),
      { params: Promise.resolve({ id: memory.id }) },
    );
    expect(deleted.status).toBe(404);
    expect(await alice.getMemory(memory.id)).not.toBeNull();

    const confirmed = await confirmPlan(
      authedRequest(`http://localhost/api/projects/plans/${plan.id}/confirm`, {
        method: "POST",
        userId: "bob",
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: plan.id }) },
    );
    expect(confirmed.status).toBe(404);
    expect((await alice.getProjectPlan(plan.id))?.status).not.toBe("approved");

    const thread = await getProjectMessages(
      authedRequest(`http://localhost/api/projects/${project.id}/messages`, { userId: "bob" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    expect(thread.status).toBe(404);

    const posted = await postProjectMessage(
      authedRequest(`http://localhost/api/projects/${project.id}/messages`, {
        method: "POST",
        userId: "bob",
        body: JSON.stringify({ content: "Bob should not write here" }),
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
    expect(posted.status).toBe(404);
    expect(await alice.listProjectMessages(project.id)).toHaveLength(1);
  });

  it("never returns another user's push subscriptions", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.upsertPushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/alice",
      p256dh: "alice-p256dh-key-value-123456",
      auth: "alice-auth-key",
    });
    await bob.upsertPushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/bob",
      p256dh: "bob-p256dh-key-value-12345678",
      auth: "bob-auth-keyxx",
    });
    expect((await alice.listPushSubscriptions()).map((row) => row.endpoint)).toEqual([
      "https://fcm.googleapis.com/fcm/send/alice",
    ]);
    expect(await alice.deletePushSubscription("https://fcm.googleapis.com/fcm/send/bob")).toBe(
      false,
    );
    expect(await bob.listPushSubscriptions()).toHaveLength(1);
  });

  it("does not let another user delete a different browser binding", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.upsertPushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/alice-device",
      p256dh: "alice-p256dh-key-value-123456",
      auth: "alice-auth-key",
    });
    expect(
      await bob.deletePushSubscription("https://fcm.googleapis.com/fcm/send/alice-device"),
    ).toBe(false);
    expect(await alice.listPushSubscriptions()).toHaveLength(1);
  });
});
