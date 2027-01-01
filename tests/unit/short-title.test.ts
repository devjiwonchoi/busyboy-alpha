import { describe, expect, it } from "vitest";
import { fallbackShortTitle, normalizeShortTitle } from "@/lib/short-title";

describe("short titles", () => {
  it("strips backticks and repo prefixes, then keeps up to 6 words", () => {
    expect(
      fallbackShortTitle({
        intention:
          "Add `MVP status` to README in devjiwonchoi/busyboy-alpha for local setup notes",
      }),
    ).toBe("Add MVP status to README");
  });

  it("does not end a fallback title on a dangling word", () => {
    expect(
      fallbackShortTitle({
        intention:
          "Open https://example.com in a browser, capture the homepage, and save a screenshot",
      }),
    ).toBe("Open in a browser");
  });

  it("normalizes a model title to 3-6 words", () => {
    expect(
      normalizeShortTitle("Add MVP status to README", {
        intention: "long original intention",
      }),
    ).toBe("Add MVP status to README");
    expect(
      normalizeShortTitle("Hi", { intention: "Add MVP status to the README file" }),
    ).toBe("Add MVP status to the README");
  });
});
