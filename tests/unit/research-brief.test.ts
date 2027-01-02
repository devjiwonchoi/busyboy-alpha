import { describe, expect, it } from "vitest";
import { researchSourceType } from "@/lib/research-brief";

describe("research source type", () => {
  it("labels web, Notion, Slack, and GitHub sources", () => {
    expect(researchSourceType("https://nextjs.org/docs")).toBe("Web article");
    expect(researchSourceType("https://www.notion.so/onboarding")).toBe("Notion");
    expect(researchSourceType("https://app.slack.com/archives/C1")).toBe("Slack");
    expect(researchSourceType("https://github.com/acme/web")).toBe("GitHub");
  });
});
