import "server-only";

import { GITHUB_API, GITHUB_GRAPHQL, githubApiFetch } from "./github-api";
import { lookupPullRequestHead, readFailedCheckLogs } from "./github-publish";
import { readPullRequestStatus } from "./github-pr-status";
import {
  parseGithubRepoFullName,
  truncateSandboxText,
} from "./agent/sandbox-security";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "busyboy-alpha",
  "X-GitHub-Api-Version": "2022-11-28",
} as const;

type FetchFn = typeof fetch;

export type GithubReadContext = {
  owner: string;
  repo: string;
  token: string;
  fetchFn?: FetchFn;
};

function headers(token: string): HeadersInit {
  return {
    ...GITHUB_HEADERS,
    Authorization: `Bearer ${token}`,
  };
}

async function githubJson<T>(
  ctx: GithubReadContext,
  url: string,
  init?: RequestInit,
): Promise<{ status: number; body: T | null }> {
  const fetchFn = ctx.fetchFn ?? fetch;
  const response = await githubApiFetch(fetchFn, url, {
    ...init,
    headers: {
      ...headers(ctx.token),
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, body };
}

function repoOf(ctx: GithubReadContext) {
  return parseGithubRepoFullName(`${ctx.owner}/${ctx.repo}`);
}

function redactReadText(value: string, max = 4_000): string {
  return truncateSandboxText(value, max);
}

export async function readGithubPullRequestHead(input: GithubReadContext & {
  prNumber: number;
}) {
  const repo = repoOf(input);
  const head = await lookupPullRequestHead({
    owner: repo.owner,
    repo: repo.repo,
    prNumber: input.prNumber,
    token: input.token,
    fetchFn: input.fetchFn,
  });
  if (!head) {
    throw new Error(`Could not read pull request #${input.prNumber}.`);
  }
  return {
    prNumber: input.prNumber,
    branch: head.branch,
    sha: head.sha,
    url: head.url,
    draft: head.draft,
  };
}

export async function readGithubPullRequestStatus(input: GithubReadContext & {
  prNumber: number;
}) {
  const repo = repoOf(input);
  const prUrl = `https://github.com/${repo.owner}/${repo.repo}/pull/${input.prNumber}`;
  const status = await readPullRequestStatus({
    prUrl,
    token: input.token,
    fetchFn: input.fetchFn,
  });
  return {
    prNumber: input.prNumber,
    url: status.prUrl,
    prState: status.prState,
    ciState: status.ciState,
    draft: status.draft,
    title: status.title,
    headBranch: status.headBranch,
    headSha: status.headSha,
  };
}

export async function readGithubPullRequestChecks(input: GithubReadContext & {
  prNumber: number;
}) {
  const status = await readGithubPullRequestStatus(input);
  if (!status.headSha) {
    return { ...status, checks: [] as Array<Record<string, unknown>> };
  }
  const repo = repoOf(input);
  const checks = await githubJson<{
    check_runs?: Array<{
      id?: number;
      name?: string;
      status?: string;
      conclusion?: string | null;
      html_url?: string;
      output?: { title?: string; summary?: string };
    }>;
  }>(
    input,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/commits/${status.headSha}/check-runs`,
  );
  return {
    ...status,
    checks: (checks.body?.check_runs ?? []).map((check) => ({
      id: check.id ?? null,
      name: check.name ?? "check",
      status: check.status ?? "unknown",
      conclusion: check.conclusion ?? null,
      title: check.output?.title ?? null,
      summary: check.output?.summary
        ? redactReadText(check.output.summary, 1_000)
        : null,
    })),
  };
}

export async function readGithubFailedCiLogs(input: GithubReadContext & {
  prNumber: number;
}) {
  const status = await readGithubPullRequestStatus(input);
  if (!status.headSha) {
    return {
      prNumber: input.prNumber,
      ciState: status.ciState,
      logs: "CI logs are unavailable because the pull request head SHA is missing.",
    };
  }
  const repo = repoOf(input);
  const logs = await readFailedCheckLogs({
    owner: repo.owner,
    repo: repo.repo,
    sha: status.headSha,
    token: input.token,
    fetchFn: input.fetchFn,
  });
  return {
    prNumber: input.prNumber,
    ciState: status.ciState,
    headSha: status.headSha,
    logs: redactReadText(logs),
  };
}

export async function readGithubPullRequestReviews(input: GithubReadContext & {
  prNumber: number;
}) {
  const repo = repoOf(input);
  const [reviews, comments, threads] = await Promise.all([
    githubJson<
      Array<{
        id?: number;
        user?: { login?: string };
        state?: string;
        body?: string;
      }>
    >(
      input,
      `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/pulls/${input.prNumber}/reviews`,
    ),
    githubJson<
      Array<{
        id?: number;
        user?: { login?: string };
        body?: string;
        path?: string;
        line?: number | null;
      }>
    >(
      input,
      `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/pulls/${input.prNumber}/comments`,
    ),
    githubApiFetch(input.fetchFn ?? fetch, GITHUB_GRAPHQL, {
      method: "POST",
      headers: {
        ...headers(input.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `query($owner:String!,$repo:String!,$number:Int!){
          repository(owner:$owner,name:$repo){
            pullRequest(number:$number){
              reviewThreads(first:50){
                nodes{
                  isResolved
                  comments(first:20){
                    nodes{ body path author { login } }
                  }
                }
              }
            }
          }
        }`,
        variables: {
          owner: repo.owner,
          repo: repo.repo,
          number: input.prNumber,
        },
      }),
    }),
  ]);

  const threadBody = (await threads.json().catch(() => null)) as {
    data?: {
      repository?: {
        pullRequest?: {
          reviewThreads?: {
            nodes?: Array<{
              isResolved?: boolean;
              comments?: {
                nodes?: Array<{
                  body?: string;
                  path?: string;
                  author?: { login?: string };
                }>;
              };
            }>;
          };
        };
      };
    };
  } | null;

  return {
    prNumber: input.prNumber,
    reviews: (reviews.body ?? []).map((review) => ({
      id: review.id ?? null,
      author: review.user?.login ?? null,
      state: review.state ?? null,
      body: review.body ? redactReadText(review.body, 1_000) : "",
    })),
    comments: (comments.body ?? []).map((comment) => ({
      id: comment.id ?? null,
      author: comment.user?.login ?? null,
      path: comment.path ?? null,
      line: comment.line ?? null,
      body: comment.body ? redactReadText(comment.body, 1_000) : "",
    })),
    threads: (threadBody?.data?.repository?.pullRequest?.reviewThreads?.nodes ?? []).map(
      (thread) => ({
        resolved: Boolean(thread.isResolved),
        comments: (thread.comments?.nodes ?? []).map((comment) => ({
          author: comment.author?.login ?? null,
          path: comment.path ?? null,
          body: comment.body ? redactReadText(comment.body, 1_000) : "",
        })),
      }),
    ),
  };
}

export async function readGithubIssue(input: GithubReadContext & {
  issueNumber: number;
}) {
  const repo = repoOf(input);
  const issue = await githubJson<{
    number?: number;
    title?: string;
    body?: string;
    state?: string;
    html_url?: string;
    pull_request?: unknown;
    user?: { login?: string };
  }>(
    input,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/issues/${input.issueNumber}`,
  );
  if (issue.status !== 200 || !issue.body) {
    throw new Error(`Could not read issue #${input.issueNumber}.`);
  }
  const comments = await githubJson<
    Array<{ user?: { login?: string }; body?: string }>
  >(
    input,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/issues/${input.issueNumber}/comments`,
  );
  return {
    number: issue.body.number ?? input.issueNumber,
    title: issue.body.title ?? "",
    body: issue.body.body ? redactReadText(issue.body.body) : "",
    state: issue.body.state ?? "unknown",
    url: issue.body.html_url ?? null,
    author: issue.body.user?.login ?? null,
    isPullRequest: Boolean(issue.body.pull_request),
    comments: (comments.body ?? []).map((comment) => ({
      author: comment.user?.login ?? null,
      body: comment.body ? redactReadText(comment.body, 1_000) : "",
    })),
  };
}
