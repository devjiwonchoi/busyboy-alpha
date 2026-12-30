import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { GET as getTasks } from "@/app/api/tasks/route";
import { GET as getUsage } from "@/app/api/usage/route";
import { GET as getConnectors } from "@/app/api/connectors/route";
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
});
