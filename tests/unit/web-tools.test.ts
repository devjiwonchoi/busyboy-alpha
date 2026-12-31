import { describe, expect, it } from "vitest";
import {
  appendSourceLinks,
  assertPublicHttpUrl,
  extractTypedPublicUrls,
  extractWebSources,
  needsWebSearch,
} from "@/lib/agent/web-tools";
import { isPublicHttpUrl, safeMarkdownHref } from "@/lib/public-http-url";
import { htmlToReadableText } from "@/lib/public-web-fetch";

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
    expect(() => assertPublicHttpUrl("http://[::ffff:7f00:1]/")).toThrow(/not allowed/);
    expect(() => assertPublicHttpUrl("http://[fe80::1]/")).toThrow(/not allowed/);
    expect(isPublicHttpUrl("https://nextjs.org/docs")).toBe(true);
    expect(isPublicHttpUrl("javascript:alert(1)")).toBe(false);
  });

  it("drops unsafe markdown hrefs and strips scripts from fetched HTML", () => {
    expect(safeMarkdownHref("https://nextjs.org/docs")).toBe("https://nextjs.org/docs");
    expect(safeMarkdownHref("javascript:alert(1)")).toBeUndefined();
    expect(safeMarkdownHref("http://127.0.0.1/admin")).toBeUndefined();
    expect(
      htmlToReadableText(
        "<html><head><title>Docs</title><script>alert(1)</script></head><body><p>Hello</p></body></html>",
      ),
    ).toEqual({ title: "Docs", content: "Hello" });
  });

  it("extracts only public URLs from the typed request", () => {
    expect(
      extractTypedPublicUrls(
        "Read https://nextjs.org/docs and ignore http://127.0.0.1/secret",
      ),
    ).toEqual(["https://nextjs.org/docs"]);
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
    expect(
      appendSourceLinks("See this.", [
        { title: "Docs](javascript:alert(1))", url: "https://nextjs.org/docs" },
      ]),
    ).toContain("[Docs\\](javascript:alert(1))](https://nextjs.org/docs)");
  });
});
