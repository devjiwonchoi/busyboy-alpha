import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { saveUserAiGatewayApiKey } from "@/lib/ai-gateway-key";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { user } from "@/lib/db/schema";
import { createScopedDb } from "@/lib/db/scoped";
import {
  assertSharedCreditAvailable,
  getSharedCreditStatus,
  isOwnerEmail,
  SharedCreditCapError,
  sharedCreditCapUsd,
} from "@/lib/shared-credit";
import { SHARED_CREDIT_CAP_MESSAGE } from "@/lib/shared-credit-copy";
import { recordUsage } from "@/lib/usage";
import { runWithUserGatewayKey } from "@/lib/ai-gateway-key";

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

describe("shared credit cap", () => {
  beforeEach(async () => {
    await resetDbForTests();
    delete process.env.BUSYBOY_SHARED_CREDIT_CAP_USD;
    delete process.env.BUSYBOY_OWNER_EMAIL;
  });

  afterEach(() => {
    delete process.env.BUSYBOY_SHARED_CREDIT_CAP_USD;
    delete process.env.BUSYBOY_OWNER_EMAIL;
  });

  it("defaults the lifetime cap to $5", () => {
    expect(sharedCreditCapUsd()).toBe(5);
    expect(SHARED_CREDIT_CAP_MESSAGE).toBe(
      "You've used your $5 of included credit. Add your own AI Gateway key to keep going.",
    );
  });

  it("reads BUSYBOY_SHARED_CREDIT_CAP_USD and a per-user override", async () => {
    process.env.BUSYBOY_SHARED_CREDIT_CAP_USD = "2.5";
    expect(sharedCreditCapUsd()).toBe(2.5);
    expect(sharedCreditCapUsd(1)).toBe(1);
  });

  it("treats the first ALLOWED_EMAILS entry as the owner", () => {
    expect(isOwnerEmail("tester@example.com")).toBe(true);
    expect(isOwnerEmail("other@example.com")).toBe(false);
    process.env.BUSYBOY_OWNER_EMAIL = "other@example.com";
    expect(isOwnerEmail("other@example.com")).toBe(true);
    expect(isOwnerEmail("tester@example.com")).toBe(false);
  });

  it("blocks a capped user once shared spend reaches the cap", async () => {
    await insertUser("guest", "guest@example.com");
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 5,
      creditSource: "shared",
    });
    const status = await getSharedCreditStatus("guest");
    expect(status.applies).toBe(true);
    expect(status.blocked).toBe(true);
    await expect(assertSharedCreditAvailable("guest")).rejects.toBeInstanceOf(
      SharedCreditCapError,
    );
  });

  it("does not count a user's own-key spend toward the shared cap", async () => {
    await insertUser("guest", "guest@example.com");
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 9,
      creditSource: "user",
    });
    const status = await getSharedCreditStatus("guest");
    expect(status.blocked).toBe(false);
    expect(status.spentUsd).toBe(0);
  });

  it("exempts the owner and users with their own key", async () => {
    await insertUser("tester", "tester@example.com");
    await recordUsage({
      userId: "tester",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 12,
      creditSource: "shared",
    });
    expect((await getSharedCreditStatus("tester")).blocked).toBe(false);

    await insertUser("guest", "guest@example.com");
    await saveUserAiGatewayApiKey("guest", "vck_guest_personal_key");
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 12,
      creditSource: "shared",
    });
    await runWithUserGatewayKey("guest", async () => {
      expect((await getSharedCreditStatus("guest")).blocked).toBe(false);
      await expect(assertSharedCreditAvailable("guest")).resolves.toBeUndefined();
    });
  });

  it("honors a per-user cap override stored on settings", async () => {
    await insertUser("guest", "guest@example.com");
    const db = createScopedDb("guest");
    await db.upsertUserSettings({});
    const appDb = await getDb();
    const { userSettings } = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    await appDb
      .update(userSettings)
      .set({ sharedCreditCapUsd: 1 })
      .where(eq(userSettings.userId, "guest"));
    await recordUsage({
      userId: "guest",
      role: "main",
      model: "mock/busyboy",
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 1,
      creditSource: "shared",
    });
    expect((await getSharedCreditStatus("guest")).blocked).toBe(true);
  });
});
