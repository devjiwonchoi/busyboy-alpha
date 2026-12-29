import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getEvents } from "@/app/api/events/route";
import { resetDbForTests } from "@/lib/db/client";
import { authedRequest } from "../helpers";

describe("SSE client disconnect", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("closes the event stream when the client aborts", async () => {
    const abort = new AbortController();
    const response = await getEvents(
      authedRequest("http://localhost/api/events", { signal: abort.signal }),
    );
    expect(response.status).toBe(200);
    expect(response.body).toBeTruthy();

    const reader = response.body!.getReader();
    abort.abort();
    await expect(reader.cancel()).resolves.toBeUndefined();
  });
});
