import { describe, expect, it } from "vitest";
import {
  appendSourceLinks,
  assertPublicHttpUrl,
  extractWebSources,
  needsWebSearch,
} from "@/lib/agent/web-tools";

describe("web search helpers", () => {
  it("detects lookup questions and URLs", () => {
    expect(needsWebSearch("What is the latest stable Next.js version?")).toBe(true);
    expect(needsWebSearch("Read https://nextjs.org/docs")).toBe(true);
    expect(needsWebSearch("hello")).toBe(false);
  });

  it("allows public http(s) URLs and rejects private or credentialed ones", () => {
    expect(assertPublicHttpUrl("https://nextjs.org/docs").hostname).toBe("nextjs.org");
    expect(assertPublicHttpUrl("https://fdic.gov/").hostname).toBe("fdic.gov");
    expect(() => assertPublicHttpUrl("javascript:alert(1)")).toThrow(/http/);
    expect(() => assertPublicHttpUrl("https://user:pass@example.com")).toThrow(/credentials/);
    expect(() => assertPublicHttpUrl("http://127.0.0.1/admin")).toThrow(/not allowed/);
    expect(() => assertPublicHttpUrl("http://192.168.0.10/secret")).toThrow(/not allowed/);
    expect(() => assertPublicHttpUrl("http://169.254.169.254/latest")).toThrow(/not allowed/);
    expect(() => assertPublicHttpUrl("http://metadata.google.internal/")).toThrow(/not allowed/);
    expect(() => assertPublicHttpUrl("http://2130706433/")).toThrow(/not allowed/);
  });

  it("extracts unique public sources from tool results", () => {
    const sources = extractWebSources({
      toolResults: [
        {
          output: {
            results: [
              { title: "Next.js Docs", url: "https://nextjs.org/docs" },
              { title: "Local", url: "http://127.0.0.1/secret" },
              { title: "Next.js Docs", url: "https://nextjs.org/docs" },
            ],
          },
        },
      ],
    });
    expect(sources).toEqual([{ title: "Next.js Docs", url: "https://nextjs.org/docs" }]);
  });

  it("appends missing source links to the reply", () => {
    expect(
      appendSourceLinks("The docs are current.", [
        { title: "Next.js Docs", url: "https://nextjs.org/docs" },
      ]),
    ).toContain("[Next.js Docs](https://nextjs.org/docs)");
  });
});
