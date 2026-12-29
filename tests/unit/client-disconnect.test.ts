import { describe, expect, it } from "vitest";
import { isClientDisconnectError } from "@/lib/client-disconnect";

describe("client disconnect errors", () => {
  it("recognizes aborted connections and ignores ordinary failures", () => {
    const aborted = new Error("aborted") as Error & { code: string };
    aborted.code = "ECONNRESET";
    expect(isClientDisconnectError(aborted)).toBe(true);

    const abortError = new Error("The operation was aborted");
    abortError.name = "AbortError";
    expect(isClientDisconnectError(abortError)).toBe(true);

    expect(isClientDisconnectError(new Error("database unavailable"))).toBe(false);
    expect(isClientDisconnectError(null)).toBe(false);
  });
});
