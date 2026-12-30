import { describe, expect, it } from "vitest";
import {
  splitTextWithPullUrls,
  withPullRequestUrl,
} from "@/lib/pr-result";
import { truncateSandboxText } from "@/lib/agent/sandbox-security";

describe("pull request result text", () => {
  it("prepends the real PR URL when the worker omitted it", () => {
    const worker =
      "README를 수정했습니다. PR 생성은 후속 자동화에 위임, 확인 안 함";
    const url = "https://github.com/devjiwonchoi/busyboy-alpha/pull/22";
    const result = withPullRequestUrl(worker, url);
    expect(result.startsWith(worker)).toBe(true);
    expect(result).toContain(url);
    expect(result.indexOf(worker)).toBeLessThan(result.indexOf(url));
  });

  it("keeps the PR URL after truncating a long worker summary", () => {
    const url = "https://github.com/devjiwonchoi/busyboy-alpha/pull/22";
    const truncated = truncateSandboxText("x".repeat(9_000), 8_000);
    const result = withPullRequestUrl(truncated, url);
    expect(result).toContain(url);
    expect(result).toContain("truncated");
  });

  it("splits GitHub pull request URLs for chat links", () => {
    const url = "https://github.com/devjiwonchoi/busyboy-alpha/pull/22";
    expect(splitTextWithPullUrls(`Pull request: ${url}`)).toEqual([
      { type: "text", value: "Pull request: " },
      { type: "url", value: url },
    ]);
  });
});
