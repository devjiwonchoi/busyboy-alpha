import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getTask } from "@/app/api/tasks/[id]/route";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { authedRequest } from "../helpers";

type QueryClient = {
  query: (...args: unknown[]) => Promise<unknown>;
};

async function wrapQueryCounter() {
  const db = await getDb();
  const client = (db as unknown as { $client: QueryClient }).$client;
  let queries = 0;
  const original = client.query.bind(client);
  client.query = async (...args: unknown[]) => {
    queries += 1;
    return original(...args);
  };
  return {
    get count() {
      return queries;
    },
    restore() {
      client.query = original;
    },
  };
}

describe("live task read", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("returns 401 when the live task read is unauthenticated", async () => {
    const response = await getTask(
      new Request("http://localhost/api/tasks/abc?live=1"),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(401);
  });

  it("reads one named task without the list reconcile path", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Refresh only this task",
      endState: "The live card can advance",
      steps: ["Plan", "Ship"],
      priority: "medium",
      status: "in_progress",
    });
    await db.updateTask(task.id, { currentStep: 1 });

    const counter = await wrapQueryCounter();
    const live = await getTask(
      authedRequest(`http://localhost/api/tasks/${task.id}?live=1`),
      { params: Promise.resolve({ id: task.id }) },
    );
    const liveQueries = counter.count;
    counter.restore();

    expect(live.status).toBe(200);
    expect(live.headers.get("Cache-Control")).toContain("no-store");
    const body = (await live.json()) as {
      task: { id: string; currentStep: number; steps: string[] };
      events?: unknown;
    };
    expect(body.task.id).toBe(task.id);
    expect(body.task.currentStep).toBe(1);
    expect(body.events).toBeUndefined();

    const fullCounter = await wrapQueryCounter();
    const full = await getTask(
      authedRequest(`http://localhost/api/tasks/${task.id}`),
      { params: Promise.resolve({ id: task.id }) },
    );
    const fullQueries = fullCounter.count;
    fullCounter.restore();
    expect(full.status).toBe(200);
    expect(liveQueries).toBeLessThan(fullQueries);
    expect(liveQueries).toBeLessThanOrEqual(8);
  });

  it("does not leak another user's task through the live read", async () => {
    const alice = createScopedDb("alice");
    const task = await alice.insertTask({
      intention: "Alice private live",
      endState: "Hidden",
      steps: ["Keep"],
      priority: "medium",
      status: "needs_you",
    });

    const response = await getTask(
      authedRequest(`http://localhost/api/tasks/${task.id}?live=1`, {
        userId: "bob",
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(response.status).toBe(404);
  });
});
