import { describe, expect, it } from "vitest";
import "../helpers";
import { withAuth } from "@/lib/with-auth";
import { authedRequest } from "../helpers";

describe("authenticated request disconnects", () => {
  it("returns an empty response when the client aborts", async () => {
    const abort = new AbortController();
    const request = authedRequest("http://localhost/api/messages", {
      signal: abort.signal,
    });
    abort.abort();

    const response = await withAuth(request, async () => {
      const error = new Error("aborted") as Error & { code: string };
      error.code = "ECONNRESET";
      throw error;
    });

    expect(response.status).toBe(204);
  });

  it("still surfaces ordinary handler failures", async () => {
    await expect(
      withAuth(authedRequest("http://localhost/api/messages"), async () => {
        throw new Error("database unavailable");
      }),
    ).rejects.toThrow("database unavailable");
  });
});
