import { beforeEach, describe, expect, it, vi } from "vitest";

const lookup = vi.fn();

vi.mock("node:dns/promises", () => ({
  lookup: (...args: unknown[]) => lookup(...args),
}));

describe("browser DNS guards", () => {
  beforeEach(() => {
    lookup.mockReset();
  });

  it("blocks a public hostname that resolves to a metadata address", async () => {
    lookup.mockResolvedValue([{ address: "169.254.169.254", family: 4 }]);
    const { assertBrowserUrl } = await import("@/lib/agent/browser-url");
    await expect(
      assertBrowserUrl("https://preview.example/latest", {
        allowTestLocal: false,
        allowLocalPreview: false,
        allowedPreviewUrl: "https://preview.example/",
      }),
    ).rejects.toThrow(/not allowed/);
  });

  it("blocks a redirect target that resolves to a private address", async () => {
    lookup.mockResolvedValue([{ address: "10.0.0.8", family: 4 }]);
    const { assertBrowserUrl } = await import("@/lib/agent/browser-url");
    await expect(
      assertBrowserUrl("https://cdn.example/redirect", {
        allowTestLocal: false,
        allowLocalPreview: false,
        allowedPreviewUrl: "https://cdn.example/",
      }),
    ).rejects.toThrow(/not allowed/);
  });

  it("allows a hostname that resolves only to public addresses", async () => {
    lookup.mockResolvedValue([{ address: "1.1.1.1", family: 4 }]);
    const { assertBrowserUrl } = await import("@/lib/agent/browser-url");
    await expect(
      assertBrowserUrl("https://example.com/app", {
        allowTestLocal: false,
        allowLocalPreview: false,
        allowedPreviewUrl: "https://example.com/",
      }),
    ).resolves.toMatchObject({ hostname: "example.com" });
  });
});
