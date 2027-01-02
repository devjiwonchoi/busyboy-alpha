import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as listMessages, POST as postMessages } from "@/app/api/messages/route";
import { POST as seedStalePending } from "@/app/api/messages/test-stale-pending/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { calendarDateInZone } from "@/lib/clock";
import { authedRequest } from "../helpers";
import { flushBackgroundWorkForTests } from "@/lib/schedule";
import { STALE_REPLY_ERROR } from "@/lib/stale-replies";

async function sendChat(content: string) {
  const posted = await postMessages(
    authedRequest("http://localhost/api/messages", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  );
  expect(posted.status).toBe(202);
  await flushBackgroundWorkForTests();
  const listed = await listMessages(authedRequest("http://localhost/api/messages"));
  expect(listed.status).toBe(200);
  return (await listed.json()) as {
    messages: Array<{
      id: string;
      role: string;
      kind: string;
      content: string;
      payload?: Record<string, unknown> | null;
    }>;
  };
}

describe("chat web search regressions", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await flushBackgroundWorkForTests();
  });

  it("answers with today's date from harness clock context", async () => {
    const { messages } = await sendChat("오늘 날짜가 뭐야?");
    const reply = [...messages].reverse().find((row) => row.kind === "assistant");
    expect(reply?.content).toContain(calendarDateInZone("Asia/Seoul"));
    expect(reply?.content).not.toContain("I don't know today's date.");
  });

  it("uses a saved user timezone when one is stored", async () => {
    const db = createScopedDb("tester");
    await db.upsertUserSettings({ timezone: "America/New_York" });
    const { messages } = await sendChat("What's today's date?");
    const reply = [...messages].reverse().find((row) => row.kind === "assistant");
    expect(reply?.content).toContain(calendarDateInZone("America/New_York"));
  });

  it("cites a cleaned search URL inline and keeps recency params on web_search", async () => {
    const { messages } = await sendChat("오늘 한국 주요 뉴스 3개만 알려줘, 출처 링크도");
    const reply = [...messages].reverse().find((row) => row.kind === "assistant");
    expect(reply?.content).toBeTruthy();
    expect(reply?.content).toMatch(/\[[^\]]+\]\(https:\/\/nextjs\.org\/docs\)/);
    expect(reply?.content).not.toMatch(/Sources:/i);
    const sources = (reply?.payload?.sources ?? []) as Array<{ title: string; url: string }>;
    expect(sources.length).toBeGreaterThan(0);
    expect(new Set(sources.map((source) => source.url)).size).toBe(sources.length);
    for (const source of sources) {
      expect(source.url).not.toMatch(/#\d+$/);
      expect(source.url).not.toBe("https://nextjs.org/");
      expect(source.title).not.toMatch(/Banner Zone|title: Next|政治/);
      expect(source.title.trim().length).toBeGreaterThan(0);
      expect(reply?.content).toContain(source.url);
    }
  });

  it("does not attach sources when a merge request only contains a URL", async () => {
    const { messages } = await sendChat(
      "Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main",
    );
    const reply = [...messages]
      .reverse()
      .find((row) => row.kind === "assistant");
    expect(reply?.content).toContain("Approve the merge card to continue.");
    const sources = reply?.payload?.sources;
    expect(sources == null || (Array.isArray(sources) && sources.length === 0)).toBe(
      true,
    );
  });

  it("turns a stale pending reply into a visible error", async () => {
    const seeded = await seedStalePending(
      authedRequest("http://localhost/api/messages/test-stale-pending", {
        method: "POST",
        body: JSON.stringify({ content: "old unanswered question" }),
      }),
    );
    expect(seeded.status).toBe(200);
    await listMessages(authedRequest("http://localhost/api/messages"));
    await flushBackgroundWorkForTests();
    const listed = await listMessages(authedRequest("http://localhost/api/messages"));
    const payload = (await listed.json()) as {
      messages: Array<{ kind: string; content: string; payload?: Record<string, unknown> | null }>;
    };
    const error = payload.messages.find((row) => row.kind === "error");
    expect(error?.content).toContain(STALE_REPLY_ERROR);
    expect(payload.messages.some((row) => row.content === "Working on it")).toBe(true);
  });
});
