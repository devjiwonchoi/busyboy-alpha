import { describe, expect, it } from "vitest";
import { parseExistingWorkTarget, taskRequestsPullRequest } from "@/lib/github-target";
import { verifyGithubWebhookSignature, signGithubWebhookBody } from "@/lib/github-webhook";
import { assertPublishableBranchName } from "@/lib/agent/sandbox-security";

describe("existing branch and PR targeting", () => {
  it("reads PR numbers and existing-branch instructions", () => {
    expect(
      parseExistingWorkTarget({
        intention: "fix PR #29's test and push to the existing branch",
        endState: "PR #29 is updated on its head branch",
      }),
    ).toMatchObject({ prNumber: 29, reuseExisting: true });

    expect(
      parseExistingWorkTarget({
        intention: "resolve #30's conflicts on its branch",
        endState: "conflicts on PR #30 are resolved",
      }).prNumber,
    ).toBe(30);

    expect(
      parseExistingWorkTarget({
        intention: "push the fix to branch busyboy/task-78edd2fe9aa8",
        endState: "the existing branch is updated",
      }).branch,
    ).toBe("busyboy/task-78edd2fe9aa8");

    expect(
      parseExistingWorkTarget({
        intention: "Implement a fix for PR #29 and push to the existing branch 1798692334175",
        endState: "PR #29 is updated",
      }),
    ).toMatchObject({ prNumber: 29, branch: null, reuseExisting: true });
  });

  it("treats PR work as a pull request loop", () => {
    expect(
      taskRequestsPullRequest({
        intention: "Open a PR that documents the GitHub App",
        endState: "PR is open",
        steps: ["edit README"],
      }),
    ).toBe(true);
  });

  it("allows existing PR head branches and still rejects main", () => {
    expect(assertPublishableBranchName("cursor/fix-ci", { allowExisting: true })).toBe(
      "cursor/fix-ci",
    );
    expect(() => assertPublishableBranchName("main", { allowExisting: true })).toThrow(
      /invalid/i,
    );
    expect(() =>
      assertPublishableBranchName("develop", {
        allowExisting: true,
        defaultBranch: "develop",
      }),
    ).toThrow(/invalid/i);
  });
});

describe("GitHub webhook signatures", () => {
  it("accepts a matching sha256 signature and rejects a bad one", () => {
    const body = '{"action":"closed"}';
    const secret = "test-github-webhook-secret";
    const signature = signGithubWebhookBody(body, secret);
    expect(
      verifyGithubWebhookSignature({
        rawBody: body,
        signatureHeader: signature,
        secret,
      }),
    ).toBe(true);
    expect(
      verifyGithubWebhookSignature({
        rawBody: body,
        signatureHeader: "sha256=deadbeef",
        secret,
      }),
    ).toBe(false);
  });
});
