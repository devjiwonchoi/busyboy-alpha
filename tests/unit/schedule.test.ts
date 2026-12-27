import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const afterMock = vi.fn();

vi.mock("next/server", () => ({
  after: (callback: () => unknown) => afterMock(callback),
}));

describe("scheduleBackground", () => {
  beforeEach(() => {
    afterMock.mockReset();
    vi.resetModules();
  });

  afterEach(() => {
    afterMock.mockReset();
  });

  it("returns the work Promise to after() so the runtime can wait for it", async () => {
    const { scheduleBackground } = await import("@/lib/schedule");
    let finished = false;
    const work = vi.fn(async () => {
      await Promise.resolve();
      finished = true;
    });

    scheduleBackground(work);

    expect(afterMock).toHaveBeenCalledTimes(1);
    const callback = afterMock.mock.calls[0]?.[0] as () => unknown;
    const result = callback();
    expect(result).toBeInstanceOf(Promise);
    await result;
    expect(work).toHaveBeenCalledTimes(1);
    expect(finished).toBe(true);
  });

  it("falls back to running work when after() is unavailable", async () => {
    afterMock.mockImplementation(() => {
      throw new Error("after unavailable");
    });
    const { scheduleBackground } = await import("@/lib/schedule");
    let finished = false;
    scheduleBackground(async () => {
      finished = true;
    });
    await vi.waitFor(() => {
      expect(finished).toBe(true);
    });
  });
});
