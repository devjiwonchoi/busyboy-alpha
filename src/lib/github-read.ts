import "server-only";

import { GITHUB_API, GITHUB_GRAPHQL, githubApiFetch } from "./github-api";
import { lookupPullRequestHead, readFailedCheckLogs } from "./github-publish";
import { readPullRequestStatus } from "./github-pr-status";
import { redactSecrets } from "./format-error";
import {
  GithubAppError,
  listAccessibleGithubRepos,
  resolveAgentGithubReadToken,
  resolveAgentGithubSearchToken,
} from "./github-app";
import {
  extractGithubRepoFullName,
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

export const MAX_TREE_ENTRIES = 200;
export const MAX_FILE_BYTES = 64_000;
export const MAX_FILE_CHARS = 8_000;
export const MAX_SEARCH_RESULTS = 10;
export const MAX_SEARCH_QUERY_CHARS = 200;
export const MAX_PATH_CHARS = 512;

const SCOPE_QUALIFIER =
  /(?:^|[\s("'`]|NOT\s+)(?:repo|org|user|owner|enterprise)\s*:/i;
const SCOPE_QUALIFIER_ANY = /(?:repo|org|user|owner|enterprise)\s*:/i;

export type GithubTreeEntry = {
  path: string;
  type: string;
  size?: number;
};

export type GithubCodeContext = {
  repoFullName: string;
  tree: GithubTreeEntry[];
  files: Array<{ path: string; content: string }>;
  searchHits: Array<{ path: string; snippet: string }>;
  note: string | null;
};

function redactAndLimit(value: string, token?: string | null): string {
  let text = redactSecrets(value);
  if (token) {
    text = text.split(token).join("[redacted]");
  }
  if (text.length <= MAX_FILE_CHARS) return text;
  return `${text.slice(0, MAX_FILE_CHARS)}\n…[truncated ${text.length - MAX_FILE_CHARS} chars]`;
}

export function assertReadableRepoPath(path: string): string {
  const trimmed = path.trim().replace(/^\/+/, "");
  if (!trimmed) throw new GithubAppError("File path is required", 400);
  if (trimmed.includes("\0") || trimmed.length > MAX_PATH_CHARS) {
    throw new GithubAppError("File path is invalid", 400);
  }
  if (trimmed.split(/[\\/]/).includes("..")) {
    throw new GithubAppError("File path cannot contain '..'", 400);
  }
  return trimmed;
}

async function githubGet<T>(
  url: string,
  token: string,
  fetchFn: FetchFn,
): Promise<{ status: number; body: T | null; text: string }> {
  const response = await fetchFn(url, {
    headers: {
      ...GITHUB_HEADERS,
      Authorization: `Bearer ${token}`,
    },
  });
  const text = await response.text();
  let body: T | null = null;
  try {
    body = text ? (JSON.parse(text) as T) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body, text };
}

export async function resolveProjectRepoFullName(
  userId: string,
  hinted?: string | null,
): Promise<string | null> {
  if (hinted?.trim()) {
    try {
      const parsed = parseGithubRepoFullName(hinted.trim());
      return `${parsed.owner}/${parsed.repo}`;
    } catch {
      // Fall through to the user's accessible repos.
    }
  }
  const repos = await listAccessibleGithubRepos(userId);
  return repos[0]?.fullName ?? null;
}

export async function listRepoTree(input: {
  userId: string;
  repoFullName: string;
  fetchFn?: FetchFn;
}): Promise<GithubTreeEntry[]> {
  const parsed = parseGithubRepoFullName(input.repoFullName);
  const fetchFn = input.fetchFn ?? fetch;
  const token = await resolveAgentGithubReadToken({
    userId: input.userId,
    owner: parsed.owner,
    repo: parsed.repo,
    fetchFn,
  });
  const { status, body } = await githubGet<{
    tree?: Array<{ path?: string; type?: string; size?: number }>;
    truncated?: boolean;
  }>(
    `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/git/trees/HEAD?recursive=1`,
    token,
    fetchFn,
  );
  if (status !== 200 || !body?.tree) {
    throw new GithubAppError(`Could not list the ${input.repoFullName} tree`, status || 502);
  }
  return body.tree
    .filter((entry) => typeof entry.path === "string" && entry.path)
    .slice(0, MAX_TREE_ENTRIES)
    .map((entry) => ({
      path: redactAndLimit(entry.path ?? "", token),
      type: entry.type ?? "blob",
      size: entry.size,
    }));
}

export async function readRepoFile(input: {
  userId: string;
  repoFullName: string;
  path: string;
  fetchFn?: FetchFn;
}): Promise<{ path: string; content: string }> {
  const parsed = parseGithubRepoFullName(input.repoFullName);
  const path = assertReadableRepoPath(input.path);
  const fetchFn = input.fetchFn ?? fetch;
  const token = await resolveAgentGithubReadToken({
    userId: input.userId,
    owner: parsed.owner,
    repo: parsed.repo,
    fetchFn,
  });
  const { status, body } = await githubGet<{
    type?: string;
    encoding?: string;
    content?: string;
    size?: number;
  }>(
    `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/contents/${path
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`,
    token,
    fetchFn,
  );
  if (status !== 200 || !body) {
    throw new GithubAppError(`Could not read ${path} in ${input.repoFullName}`, status || 502);
  }
  if (body.type && body.type !== "file") {
    throw new GithubAppError(`${path} is not a file`, 400);
  }
  if ((body.size ?? 0) > MAX_FILE_BYTES) {
    throw new GithubAppError(`${path} is larger than the read limit`, 413);
  }
  const raw =
    body.encoding === "base64" && body.content
      ? Buffer.from(body.content.replace(/\n/g, ""), "base64").toString("utf8")
      : (body.content ?? "");
  if (Buffer.byteLength(raw, "utf8") > MAX_FILE_BYTES) {
    throw new GithubAppError(`${path} is larger than the read limit`, 413);
  }
  return { path, content: redactAndLimit(raw, token) };
}

export function assertSafeRepoSearchQuery(query: string): string {
  const trimmed = query.trim().slice(0, MAX_SEARCH_QUERY_CHARS);
  if (!trimmed) throw new GithubAppError("Search query is required", 400);
  if (SCOPE_QUALIFIER.test(trimmed) || SCOPE_QUALIFIER_ANY.test(trimmed)) {
    throw new GithubAppError(
      "Search query cannot include repository scope qualifiers",
      400,
    );
  }
  const terms = trimmed.match(/[A-Za-z0-9_./-]+/g) ?? [];
  const safe = terms.join(" ").trim();
  if (!safe) throw new GithubAppError("Search query is required", 400);
  return safe;
}

export function buildRepoScopedSearchQuery(
  safeQuery: string,
  owner: string,
  repo: string,
): string {
  return `${safeQuery} repo:${owner}/${repo}`;
}

function searchHitRepoFullName(item: {
  repository?: { full_name?: string; html_url?: string } | null;
  html_url?: string;
}): string | null {
  const fullName = item.repository?.full_name?.trim();
  if (fullName) {
    try {
      const parsed = parseGithubRepoFullName(fullName);
      return `${parsed.owner}/${parsed.repo}`.toLowerCase();
    } catch {
      return null;
    }
  }
  const url = item.repository?.html_url ?? item.html_url ?? "";
  const match = url.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/|$)/i,
  );
  if (!match?.[1] || !match[2]) return null;
  return `${match[1]}/${match[2]}`.toLowerCase();
}

export async function searchRepoCode(input: {
  userId: string;
  repoFullName: string;
  query: string;
  fetchFn?: FetchFn;
}): Promise<Array<{ path: string; snippet: string }>> {
  const parsed = parseGithubRepoFullName(input.repoFullName);
  const authorizedRepo = `${parsed.owner}/${parsed.repo}`.toLowerCase();
  const safeQuery = assertSafeRepoSearchQuery(input.query);
  const fetchFn = input.fetchFn ?? fetch;
  const token = await resolveAgentGithubSearchToken({
    userId: input.userId,
    owner: parsed.owner,
    repo: parsed.repo,
    fetchFn,
  });
  const q = encodeURIComponent(
    buildRepoScopedSearchQuery(safeQuery, parsed.owner, parsed.repo),
  );
  const response = await fetchFn(
    `${GITHUB_API}/search/code?q=${q}&per_page=${MAX_SEARCH_RESULTS}`,
    {
      headers: {
        ...GITHUB_HEADERS,
        Accept: "application/vnd.github.text-match+json",
        Authorization: `Bearer ${token}`,
      },
    },
  );
  const text = await response.text();
  type SearchBody = {
    items?: Array<{
      path?: string;
      html_url?: string;
      repository?: { full_name?: string; html_url?: string } | null;
      text_matches?: Array<{ fragment?: string }>;
    }>;
  };
  let body: SearchBody | null = null;
  try {
    body = text ? (JSON.parse(text) as SearchBody) : null;
  } catch {
    body = null;
  }
  const status = response.status;
  if (status !== 200 || !body) {
    throw new GithubAppError(`Could not search ${input.repoFullName}`, status || 502);
  }
  return (body.items ?? [])
    .filter((item) => searchHitRepoFullName(item) === authorizedRepo)
    .slice(0, MAX_SEARCH_RESULTS)
    .map((item) => ({
      path: redactAndLimit(item.path ?? "", token),
      snippet: redactAndLimit(item.text_matches?.[0]?.fragment ?? "", token),
    }));
}

export function mentionsRepoRead(message: string): boolean {
  return /\b(read|open|show|search|look at|inspect|tree|readme|file|code|repo|repository)\b/i.test(
    message,
  );
}

export async function gatherRepoCodeContext(input: {
  userId: string;
  repoFullName?: string | null;
  message?: string;
  fetchFn?: FetchFn;
}): Promise<GithubCodeContext | null> {
  const hinted =
    input.repoFullName ??
    (input.message ? extractGithubRepoFullName(input.message) : null);
  const repoFullName = await resolveProjectRepoFullName(input.userId, hinted);
  if (!repoFullName) {
    return {
      repoFullName: "",
      tree: [],
      files: [],
      searchHits: [],
      note: "No GitHub repository is connected for read access.",
    };
  }

  try {
    const tree = await listRepoTree({
      userId: input.userId,
      repoFullName,
      fetchFn: input.fetchFn,
    });
    const preferred = ["README.md", "AGENTS.md", "package.json"].filter((path) =>
      tree.some((entry) => entry.path === path),
    );
    const files = [];
    for (const path of preferred.slice(0, 3)) {
      files.push(
        await readRepoFile({
          userId: input.userId,
          repoFullName,
          path,
          fetchFn: input.fetchFn,
        }),
      );
    }
    let searchHits: Array<{ path: string; snippet: string }> = [];
    let note: string | null = null;
    if (input.message && mentionsRepoRead(input.message)) {
      try {
        searchHits = await searchRepoCode({
          userId: input.userId,
          repoFullName,
          query: input.message.slice(0, MAX_SEARCH_QUERY_CHARS),
          fetchFn: input.fetchFn,
        });
      } catch (error) {
        note = redactSecrets(
          error instanceof Error ? error.message : "GitHub code search failed",
        );
      }
    }
    return { repoFullName, tree, files, searchHits, note };
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub read failed";
    return {
      repoFullName,
      tree: [],
      files: [],
      searchHits: [],
      note: redactSecrets(message),
    };
  }
}

export function formatRepoCodeContext(context: GithubCodeContext | null): string {
  if (!context) return "Repository context: (none)";
  if (context.note && context.tree.length === 0) {
    return `Repository context for ${context.repoFullName || "(none)"}: ${context.note}`;
  }
  return [
    `Repository: ${context.repoFullName}`,
    `Tree (${context.tree.length} entries):`,
    ...context.tree.slice(0, 40).map((entry) => `- ${entry.type} ${entry.path}`),
    ...context.files.map(
      (file) => `BEGIN FILE ${file.path}\n${file.content}\nEND FILE ${file.path}`,
    ),
    context.searchHits.length > 0
      ? `Search hits:\n${context.searchHits
          .map((hit) => `- ${hit.path}: ${hit.snippet}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
