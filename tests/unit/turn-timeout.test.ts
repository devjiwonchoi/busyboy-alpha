import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as listMessages } from "@/app/api/messages/route";
import { POST as seedStalePending } from "@/app/api/messages/test-stale-pending/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { authedRequest } from "../helpers";
import { runMainRouter } from "@/lib/agent/main";
import { setMainLoopDriverForTests } from "@/lib/agent/main-loop";
import { STALE_REPLY_ERROR } from "@/lib/stale-replies";
import { resolveStalePendingReplies } from "@/lib/stale-replies";

describe("turn timeout and stale replies", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setMainLoopDriverForTests(null);
    delete process.env.BUSYBOY_MAIN_TURN_DEADLINE_MS;
  });

  it("hands a timed-out turn to a continued run instead of leaving it unanswered", async () => {
    process.env.BUSYBOY_MAIN_TURN_DEADLINE_MS = "400";
    let calls = 0;
    setMainLoopDriverForTests(async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((resolve) => setTimeout(resolve, 1_200));
      }
      return "Recovered after the turn deadline.";
    });

    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Please keep working until this reply is ready.",
    });
    await runMainRouter("tester", message.id);

    const rows = await db.listMainMessages();
    const reply = rows.find(
      (row) =>
        row.kind === "assistant" &&
        row.payload &&
        row.payload.inReplyTo === message.id,
    );
    expect(reply?.content).toContain("Recovered after the turn deadline.");
    expect(rows.some((row) => row.kind === "error")).toBe(false);
    expect(calls).toBeGreaterThan(1);
  });

  it("shows a visible recovery error when a continued turn still cannot finish", async () => {
    process.env.BUSYBOY_MAIN_TURN_DEADLINE_MS = "400";
    setMainLoopDriverForTests(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      return "too late";
    });

    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "This turn cannot finish in time.",
    });
    await runMainRouter("tester", message.id);

    const rows = await db.listMainMessages();
    const error = rows.find((row) => row.kind === "error");
    expect(error?.content).toContain(STALE_REPLY_ERROR);
    expect(error?.payload?.inReplyTo).toBe(message.id);
    expect(error?.payload?.recovery).toBe("resend");
  });

  it("does not mark a legacy answered message stale after a later user message", async () => {
    const db = createScopedDb("tester");
    const first = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "안녕?",
      createdAt: new Date(Date.now() - 50 * 60 * 1000),
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "안녕하세요.",
      createdAt: new Date(Date.now() - 49 * 60 * 1000),
    });
    const second = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "다음 질문",
      createdAt: new Date(Date.now() - 40 * 60 * 1000),
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "다음 답변",
      createdAt: new Date(Date.now() - 39 * 60 * 1000),
    });

    await resolveStalePendingReplies("tester");
    const rows = await db.listMainMessages();
    expect(
      rows.some(
        (row) =>
          row.kind === "error" &&
          (row.payload?.inReplyTo === first.id ||
            row.payload?.inReplyTo === second.id),
      ),
    ).toBe(false);
  });

  it("does not let a later unlabeled reply hide a stale unanswered message", async () => {
    const seeded = await seedStalePending(
      authedRequest("http://localhost/api/messages/test-stale-pending", {
        method: "POST",
        body: JSON.stringify({ content: "first unanswered question" }),
      }),
    );
    expect(seeded.status).toBe(200);
    const first = (await seeded.json()) as { id: string };

    const db = createScopedDb("tester");
    const laterUser = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "second question",
      createdAt: new Date(Date.now() - 50 * 60 * 1000),
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: " unlabeled reply for the later question",
      createdAt: new Date(Date.now() - 49 * 60 * 1000),
    });

    await resolveStalePendingReplies("tester");
    const listed = await listMessages(authedRequest("http://localhost/api/messages"));
    const payload = (await listed.json()) as {
      messages: Array<{
        kind: string;
        content: string;
        payload?: Record<string, unknown> | null;
      }>;
    };
    const firstError = payload.messages.find(
      (row) => row.kind === "error" && row.payload?.inReplyTo === first.id,
    );
    expect(firstError?.content).toContain(STALE_REPLY_ERROR);
    expect(
      payload.messages.some(
        (row) => row.kind === "error" && row.payload?.inReplyTo === laterUser.id,
      ),
    ).toBe(false);
  });
});
