import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { saveUserAiGatewayApiKey } from "@/lib/ai-gateway-key";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { notifyEvents, user } from "@/lib/db/schema";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { executeApprovedTask } from "@/lib/agent/worker";
import {
  FORCE_GATEWAY_402_MESSAGE,
  FORCE_WORKER_GATEWAY_402_INTENTION,
} from "@/lib/agent/mock-provider";
import {
  SHARED_GATEWAY_OWNER_NOTICE,
  SHARED_GATEWAY_UNAVAILABLE_MESSAGE,
  USER_GATEWAY_EMPTY_MESSAGE,
} from "@/lib/gateway-credit-copy";
import { eq } from "drizzle-orm";

async function insertUser(id: string, email: string) {
  const db = await getDb();
  await db
    .insert(user)
    .values({
      id,
      name: id,
      email,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoNothing();
}

describe("gateway 402 insufficient funds", () => {
  beforeEach(async () => {
    await resetDbForTests();
    delete process.env.BUSYBOY_OWNER_EMAIL;
  });

  afterEach(() => {
    delete process.env.BUSYBOY_OWNER_EMAIL;
  });

  it("shows the shared-credit recovery action for a keyless user and notifies the owner once", async () => {
    await insertUser("tester", "tester@example.com");
    await insertUser("guest", "guest@example.com");
    const guest = createScopedDb("guest");
    const first = await guest.insertMessage({
      role: "user",
      kind: "user",
      content: `Hello ${FORCE_GATEWAY_402_MESSAGE}`,
    });
    await runMainRouter("guest", first.id);

    const afterFirst = await guest.listMainMessages();
    const error = afterFirst.find((row) => row.kind === "error");
    expect(error?.content).toBe(SHARED_GATEWAY_UNAVAILABLE_MESSAGE);
    expect(error?.payload).toMatchObject({
      gatewayInsufficientFunds: true,
      retryable: false,
      creditSource: "shared",
      recoveryHref: "/settings#ai-gateway-key",
      recoveryLabel: "Add your AI Gateway key",
      statusCode: 402,
    });

    const owner = createScopedDb("tester");
    const ownerMessages = await owner.listMainMessages();
    expect(
      ownerMessages.filter((row) => row.content.includes(SHARED_GATEWAY_OWNER_NOTICE)),
    ).toHaveLength(1);

    const second = await guest.insertMessage({
      role: "user",
      kind: "user",
      content: `Again ${FORCE_GATEWAY_402_MESSAGE}`,
    });
    await runMainRouter("guest", second.id);
    const ownerAgain = await owner.listMainMessages();
    expect(
      ownerAgain.filter((row) => row.content.includes(SHARED_GATEWAY_OWNER_NOTICE)),
    ).toHaveLength(1);

    const db = await getDb();
    const events = await db
      .select()
      .from(notifyEvents)
      .where(eq(notifyEvents.userId, "tester"));
    expect(events.filter((row) => row.dedupeKey === "gateway_credit:shared-empty")).toHaveLength(
      1,
    );
  });

  it("gives the owner a top-up action when shared Gateway credit is empty", async () => {
    await insertUser("tester", "tester@example.com");
    const owner = createScopedDb("tester");
    const message = await owner.insertMessage({
      role: "user",
      kind: "user",
      content: `Hello ${FORCE_GATEWAY_402_MESSAGE}`,
    });
    await runMainRouter("tester", message.id);

    const rows = await owner.listMainMessages();
    const error = rows.find((row) => row.kind === "error");
    expect(error?.content).toBe(SHARED_GATEWAY_UNAVAILABLE_MESSAGE);
    expect(error?.payload).toMatchObject({
      gatewayInsufficientFunds: true,
      retryable: false,
      creditSource: "shared",
      recoveryHref: "https://vercel.com/dashboard",
      recoveryLabel: "Top up AI Gateway",
      statusCode: 402,
    });
  });

  it("tells a user with their own key to top up and does not notify the owner", async () => {
    await insertUser("tester", "tester@example.com");
    await insertUser("keyed", "keyed@example.com");
    await saveUserAiGatewayApiKey("keyed", "vck_test_user_key_123456");
    const db = createScopedDb("keyed");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `Hello ${FORCE_GATEWAY_402_MESSAGE}`,
    });
    await runMainRouter("keyed", message.id);

    const rows = await db.listMainMessages();
    const error = rows.find((row) => row.kind === "error");
    expect(error?.content).toBe(USER_GATEWAY_EMPTY_MESSAGE);
    expect(error?.payload).toMatchObject({
      gatewayInsufficientFunds: true,
      retryable: false,
      creditSource: "user",
      recoveryHref: "https://vercel.com/dashboard",
      recoveryLabel: "Top up AI Gateway",
    });

    const owner = createScopedDb("tester");
    const ownerMessages = await owner.listMainMessages();
    expect(
      ownerMessages.some((row) => row.content.includes(SHARED_GATEWAY_OWNER_NOTICE)),
    ).toBe(false);
  });

  it("parks a worker 402 as Needs You without automatic recovery retries", async () => {
    await insertUser("guest", "guest@example.com");
    const db = createScopedDb("guest");
    const task = await db.insertTask({
      intention: `Write a note ${FORCE_WORKER_GATEWAY_402_INTENTION}`,
      endState: "It should stop on a 402",
      steps: ["write"],
      priority: 1,
      status: "in_progress",
    });

    await expect(executeApprovedTask("guest", task.id)).rejects.toThrow(
      /positive credit balance/,
    );
    const { flushBackgroundWorkForTests } = await import("@/lib/schedule");
    await flushBackgroundWorkForTests();

    const parked = await db.getTask(task.id);
    expect(parked?.status).toBe("needs_you");
    expect(parked?.recoveryAttempt ?? 0).toBe(0);
    expect(parked?.needsYouAction?.label).toBe("Add your AI Gateway key");
    const events = await db.listTaskEvents(task.id);
    expect(events.some((event) => event.type === "recovery_attempt")).toBe(false);
  });
});
