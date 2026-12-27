import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { GET as compactCron } from "@/app/api/cron/compact-main/route";
import * as mainAgent from "@/lib/agent/main";
import { compactMain } from "@/lib/agent/main";
import { mockProvider } from "@/lib/agent/mock-provider";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { gatewayModel } from "@/lib/env";

async function seedHistory(userId: string) {
  const db = createScopedDb(userId);
  for (let index = 0; index < 12; index += 1) {
    await db.insertMessage({
      role: index % 2 === 0 ? "user" : "assistant",
      kind: index % 2 === 0 ? "user" : "assistant",
      content: `${userId} message ${index}`,
    });
  }
}

describe("memory compaction isolation", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("continues compacting later users when one user's compaction throws", async () => {
    await seedHistory("alice");
    await seedHistory("bob");

    vi.spyOn(mainAgent, "compactMain").mockImplementation(async (userId: string) => {
      if (userId === "alice") {
        throw new Error("invalid user model");
      }
      return `compacted ${userId}`;
    });

    const response = await compactCron(
      new Request("http://localhost/api/cron/compact-main", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { compacted: number; failed: number };
    expect(body.failed).toBe(1);
    expect(body.compacted).toBe(1);
    expect(mainAgent.compactMain).toHaveBeenCalledTimes(2);
  });

  it("falls back to the operator default model when a saved model is unavailable", async () => {
    await seedHistory("tester");
    await createScopedDb("tester").upsertUserSettings({
      mainModel: "openai/does-not-exist-999",
    });
    const compact = vi.spyOn(mockProvider, "compact");

    const summary = await compactMain("tester");
    expect(summary).toContain("Compact summary:");
    expect(compact).toHaveBeenCalledTimes(1);
    expect(gatewayModel()).toBeTruthy();
  });
});
