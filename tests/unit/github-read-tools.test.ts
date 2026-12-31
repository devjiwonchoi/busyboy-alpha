import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import {
  resetGithubMock,
  seedGithubMockIssue,
  seedGithubMockPull,
} from "@/lib/github-mock";
import { createGithubReadTools } from "@/lib/agent/github-tools";
import { GITHUB_READ_PERMISSIONS, resolveSandboxGithubReadToken } from "@/lib/github-app";
import { redactSecrets } from "@/lib/format-error";

describe("GitHub App read tools", () => {
  beforeEach(() => {
    resetGithubMock();
    process.env.BUSYBOY_GITHUB_MOCK = "1";
    seedGithubMockPull({
      number: 29,
      branch: "busyboy/task-existing29",
      title: `Existing PR ${"__BUSYBOY_CI_ALWAYS_FAIL__"}`,
      body: "__BUSYBOY_CI_ALWAYS_FAIL__",
    });
    seedGithubMockIssue({
      number: 12,
      title: "Document the GitHub App",
      body: "Please document GITHUB_APP_ID.",
    });
  });

  afterEach(() => {
    delete process.env.BUSYBOY_GITHUB_MOCK;
    resetGithubMock();
  });

  function tools() {
    return createGithubReadTools({
      owner: "devjiwonchoi",
      repo: "busyboy-alpha",
      token: "ghs_mock_token",
    });
  }

  it("mints a repo-scoped read token in mock mode", async () => {
    expect(GITHUB_READ_PERMISSIONS).toEqual({
      metadata: "read",
      contents: "read",
      pull_requests: "read",
      checks: "read",
      actions: "read",
      issues: "read",
    });
    await expect(
      resolveSandboxGithubReadToken({
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
      }),
    ).resolves.toBe("ghs_mock_token");
  });

  it("looks up an existing pull request head branch", async () => {
    const result = (await tools().github_pr_head.execute!(
      { prNumber: 29 },
      { toolCallId: "1", messages: [], context: {} },
    )) as { branch?: string; url?: string };
    expect(result.branch).toBe("busyboy/task-existing29");
    expect(result.url).toBe("https://github.com/devjiwonchoi/busyboy-alpha/pull/29");
  });

  it("reads pull request status, checks, and failing CI logs", async () => {
    const status = (await tools().github_pr_status.execute!(
      { prNumber: 29 },
      { toolCallId: "2", messages: [], context: {} },
    )) as { ciState?: string; headBranch?: string };
    expect(status.headBranch).toBe("busyboy/task-existing29");
    expect(status.ciState).toBe("failing");

    const checks = (await tools().github_pr_checks.execute!(
      { prNumber: 29 },
      { toolCallId: "3", messages: [], context: {} },
    )) as { checks?: Array<{ conclusion?: string | null }> };
    expect(checks.checks?.[0]?.conclusion).toBe("failure");

    const logs = (await tools().github_ci_logs.execute!(
      { prNumber: 29 },
      { toolCallId: "4", messages: [], context: {} },
    )) as { logs?: string };
    expect(logs.logs).toMatch(/quality failed|existing branch/i);
  });

  it("reads failing Actions job logs from the check run job URL", async () => {
    const { actionsJobIdFromCheck, readFailedCheckLogs } = await import(
      "@/lib/github-publish"
    );
    expect(
      actionsJobIdFromCheck({
        id: 99,
        details_url:
          "https://github.com/devjiwonchoi/busyboy-alpha/actions/runs/12/job/34",
      }),
    ).toBe(34);
    expect(actionsJobIdFromCheck({ id: 99 })).toBeNull();

    const seen: string[] = [];
    const logs = await readFailedCheckLogs({
      owner: "devjiwonchoi",
      repo: "busyboy-alpha",
      sha: "dddddddddddddddddddddddddddddddddddddddd",
      token: "ghs_mock_token",
      fetchFn: (async (url) => {
        seen.push(String(url));
        if (String(url).includes("/check-runs")) {
          return Response.json({
            check_runs: [
              {
                id: 99,
                name: "quality",
                conclusion: "failure",
                details_url:
                  "https://github.com/devjiwonchoi/busyboy-alpha/actions/runs/12/job/34",
                output: { title: "quality failed", summary: "boom" },
              },
            ],
          });
        }
        if (String(url).includes("/actions/jobs/34/logs")) {
          return new Response("job log: expected existing branch", { status: 200 });
        }
        return new Response("missing", { status: 404 });
      }) as typeof fetch,
    });
    expect(seen.some((url) => url.includes("/actions/jobs/34/logs"))).toBe(true);
    expect(seen.some((url) => url.includes("/actions/jobs/99/logs"))).toBe(false);
    expect(logs).toContain("job log: expected existing branch");
    expect(logs).not.toContain("ghs_mock_token");
  });

  it("reads review comments, review threads, and issues", async () => {
    const reviews = (await tools().github_pr_reviews.execute!(
      { prNumber: 29 },
      { toolCallId: "5", messages: [], context: {} },
    )) as {
      comments?: Array<{ body?: string }>;
      threads?: Array<{ resolved?: boolean }>;
    };
    expect(reviews.comments?.[0]?.body).toMatch(/same branch/i);
    expect(reviews.threads?.[0]?.resolved).toBe(false);

    const issue = (await tools().github_issue.execute!(
      { issueNumber: 12 },
      { toolCallId: "6", messages: [], context: {} },
    )) as { title?: string; comments?: Array<{ body?: string }> };
    expect(issue.title).toBe("Document the GitHub App");
    expect(issue.comments?.[0]?.body).toMatch(/Reproduced/);
  });

  it("redacts installation tokens from model-visible tool output", async () => {
    const leaked = (await tools().github_pr_status.execute!(
      { prNumber: 29 },
      { toolCallId: "7", messages: [], context: {} },
    )) as Record<string, unknown>;
    const serialized = JSON.stringify(leaked);
    expect(serialized).not.toContain("ghs_mock_token");
    expect(redactSecrets("Authorization: Bearer ghs_mock_token")).toContain("[redacted]");
  });
});
