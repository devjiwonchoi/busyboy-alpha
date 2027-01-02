import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.fn();
const getAuthMock = vi.fn();
const callOrder: string[] = [];

vi.mock("next/headers", () => ({
  headers: () => headersMock(),
}));

vi.mock("@/lib/auth", () => ({
  getAuth: () => getAuthMock(),
}));

describe("getSessionUser dynamic rendering", () => {
  beforeEach(() => {
    callOrder.length = 0;
    headersMock.mockReset();
    getAuthMock.mockReset();
    headersMock.mockImplementation(async () => {
      callOrder.push("headers");
      return new Headers();
    });
    process.env.BUSYBOY_TEST_AUTH = "0";
    vi.resetModules();
  });

  afterEach(() => {
    process.env.BUSYBOY_TEST_AUTH = "1";
  });

  it("reads headers before getAuth and returns null when auth is missing", async () => {
    getAuthMock.mockImplementation(async () => {
      callOrder.push("getAuth");
      return null;
    });
    const { getSessionUser } = await import("@/lib/session");
    await expect(getSessionUser()).resolves.toBeNull();
    expect(callOrder).toEqual(["headers", "getAuth"]);
  });

  it("reads headers before getAuth and returns null when auth init fails", async () => {
    getAuthMock.mockImplementation(async () => {
      callOrder.push("getAuth");
      throw new Error("database unavailable");
    });
    const { getSessionUser } = await import("@/lib/session");
    await expect(getSessionUser()).resolves.toBeNull();
    expect(callOrder).toEqual(["headers", "getAuth"]);
  });

  it("rethrows Next.js dynamic rendering errors", async () => {
    const dynamicError = Object.assign(new Error("Dynamic server usage: headers"), {
      digest: "DYNAMIC_SERVER_USAGE",
    });
    headersMock.mockImplementation(async () => {
      callOrder.push("headers");
      throw dynamicError;
    });
    const { getSessionUser } = await import("@/lib/session");
    await expect(getSessionUser()).rejects.toBe(dynamicError);
    expect(getAuthMock).not.toHaveBeenCalled();
  });
});
