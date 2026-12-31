import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const lookup = vi.fn();
const request = vi.fn();

vi.mock("node:dns/promises", () => ({
  lookup: (...args: unknown[]) => lookup(...args),
}));

vi.mock("node:https", () => ({
  default: {
    request: (...args: unknown[]) => request(...args),
  },
}));

vi.mock("node:http", () => ({
  default: {
    request: (...args: unknown[]) => request(...args),
  },
}));

function mockResponse(input: {
  status: number;
  location?: string;
  contentType?: string;
  body: string;
}) {
  request.mockImplementation((_options, callback) => {
    const res = new EventEmitter() as EventEmitter & {
      statusCode: number;
      headers: Record<string, string>;
    };
    res.statusCode = input.status;
    res.headers = {
      ...(input.location ? { location: input.location } : {}),
      ...(input.contentType ? { "content-type": input.contentType } : {}),
    };
    const req = new EventEmitter() as EventEmitter & {
      destroy: () => void;
      end: () => void;
    };
    req.destroy = () => undefined;
    req.end = () => {
      callback(res);
      res.emit("data", Buffer.from(input.body));
      res.emit("end");
    };
    return req;
  });
}

describe("public web fetch", () => {
  afterEach(() => {
    lookup.mockReset();
    request.mockReset();
  });

  it("refuses a public hostname that resolves to a private address", async () => {
    lookup.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    const { fetchPublicWebPage } = await import("@/lib/public-web-fetch");
    await expect(fetchPublicWebPage("https://example.com/secret")).rejects.toThrow(
      /not allowed/,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("refuses a redirect onto a metadata address", async () => {
    lookup.mockResolvedValue([{ address: "1.1.1.1", family: 4 }]);
    mockResponse({
      status: 302,
      location: "http://169.254.169.254/latest/meta-data",
      body: "",
    });
    const { fetchPublicWebPage } = await import("@/lib/public-web-fetch");
    await expect(fetchPublicWebPage("https://example.com/out")).rejects.toThrow(
      /not allowed/,
    );
  });

  it("returns readable text from a public HTML page", async () => {
    lookup.mockResolvedValue([{ address: "1.1.1.1", family: 4 }]);
    mockResponse({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<html><head><title>Next.js Docs</title></head><body><p>App Router</p></body></html>",
    });
    const { fetchPublicWebPage } = await import("@/lib/public-web-fetch");
    await expect(fetchPublicWebPage("https://nextjs.org/docs")).resolves.toEqual({
      url: "https://nextjs.org/docs",
      title: "Next.js Docs",
      content: "App Router",
    });
  });

  it("parses dense unmatched tags in linear time", async () => {
    const { htmlToReadableText } = await import("@/lib/public-web-fetch");
    const hostile = `${"<".repeat(200_000)}${"<div".repeat(50_000)}<title>Docs`;
    const started = Date.now();
    const parsed = htmlToReadableText(hostile);
    expect(Date.now() - started).toBeLessThan(250);
    expect(parsed.title).toBe("");
    expect(parsed.content.length).toBeLessThan(hostile.length);
  });
});
