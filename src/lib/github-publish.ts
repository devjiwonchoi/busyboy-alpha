import "server-only";

import {
  githubRepoFullName,
  isAllowedGithubPullUrl,
  parseGithubRepoFullName,
  sanitizeGitText,
  sanitizePrBody,
  truncateSandboxText,
  type GithubRepoRef,
} from "./agent/sandbox-security";
import {
  assertPublishableRepoPath,
  type PublishFileChange,
} from "./agent/sandbox-export";
import { GITHUB_API, GITHUB_GRAPHQL, githubApiFetch } from "./github-api";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "busyboy-alpha",
  "X-GitHub-Api-Version": "2022-11-28",
} as const;

export type { PublishFileChange };

export type PublishResult = {
  prUrl: string | null;
  note: string | null;
  commitSha: string | null;
  branch: string;
};

type FetchFn = typeof fetch;

function githubHeaders(token: string): HeadersInit {
  return {
    ...GITHUB_HEADERS,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

async function githubJson<T>(
  fetchFn: FetchFn,
  token: string,
  url: string,
  init?: RequestInit,
): Promise<{ status: number; body: T | null }> {
  const response = await githubApiFetch(fetchFn, url, {
    ...init,
    headers: {
      ...githubHeaders(token),
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, body };
}

function encodeBlob(content: Buffer): { content: string; encoding: "utf-8" | "base64" } {
  if (content.includes(0)) {
    return { content: content.toString("base64"), encoding: "base64" };
  }
  return { content: content.toString("utf8"), encoding: "utf-8" };
}

async function resolveBaseCommit(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  baseBranch: string;
  parentBranch?: string | null;
}): Promise<{ commitSha: string; treeSha: string; baseBranch: string }> {
  const repoInfo = await githubJson<{ default_branch?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}`,
  );
  const defaultBranch =
    repoInfo.body?.default_branch?.trim() || input.baseBranch || "main";
  const resolvedDefault = /^[A-Za-z0-9._/-]+$/.test(defaultBranch) && !defaultBranch.includes("..")
    ? defaultBranch
    : "main";
  const parentBranch = input.parentBranch?.trim() || "";
  const baseBranch =
    parentBranch &&
    /^[A-Za-z0-9._/-]+$/.test(parentBranch) &&
    !parentBranch.includes("..")
      ? parentBranch
      : resolvedDefault;

  const ref = await githubJson<{ object?: { sha?: string } }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
  );
  const commitSha = ref.body?.object?.sha?.trim() ?? "";
  if (ref.status !== 200 || !/^[0-9a-f]{40}$/i.test(commitSha)) {
    throw new Error(`Could not read ${githubRepoFullName(input.repo)} ${baseBranch} head`);
  }

  const commit = await githubJson<{ tree?: { sha?: string } }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/commits/${commitSha}`,
  );
  const treeSha = commit.body?.tree?.sha?.trim() ?? "";
  if (commit.status !== 200 || !/^[0-9a-f]{40}$/i.test(treeSha)) {
    throw new Error(`Could not read ${githubRepoFullName(input.repo)} base tree`);
  }
  return { commitSha, treeSha, baseBranch: resolvedDefault };
}

async function createBlob(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  content: Buffer;
}): Promise<string> {
  const encoded = encodeBlob(input.content);
  const created = await githubJson<{ sha?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/blobs`,
    {
      method: "POST",
      body: JSON.stringify(encoded),
    },
  );
  const sha = created.body?.sha?.trim() ?? "";
  if ((created.status !== 201 && created.status !== 200) || !/^[0-9a-f]{40}$/i.test(sha)) {
    throw new Error("GitHub blob creation failed");
  }
  return sha;
}

async function upsertBranchRef(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  branch: string;
  sha: string;
  force?: boolean;
}): Promise<void> {
  const created = await githubJson<{ message?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/refs`,
    {
      method: "POST",
      body: JSON.stringify({
        ref: `refs/heads/${input.branch}`,
        sha: input.sha,
      }),
    },
  );
  if (created.status === 201 || created.status === 200) return;

  const updated = await githubJson<{ message?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/refs/heads/${encodeURIComponent(input.branch)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ sha: input.sha, force: Boolean(input.force) }),
    },
  );
  if (updated.status !== 200) {
    throw new Error(
      truncateSandboxText(
        `GitHub ref update failed (${updated.status}): ${updated.body?.message ?? created.body?.message ?? "unknown error"}`,
      ),
    );
  }
}

async function findOpenPullRequest(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  branch: string;
}): Promise<string | null> {
  const existing = await githubJson<Array<{ html_url?: string }>>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/pulls?head=${encodeURIComponent(`${input.repo.owner}:${input.branch}`)}&state=open`,
  );
  const reused = existing.body?.[0]?.html_url ?? "";
  if (existing.status === 200 && isAllowedGithubPullUrl(reused, input.repo)) {
    return reused;
  }
  return null;
}

async function openOrReusePullRequest(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
  draft?: boolean;
  reuseOnly?: boolean;
}): Promise<string> {
  const reused = await findOpenPullRequest(input);
  if (reused) return reused;
  if (input.reuseOnly) {
    throw new Error(
      `No open pull request exists for branch ${input.branch}, and a new pull request was not requested.`,
    );
  }

  const created = await githubJson<{ html_url?: string; message?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/pulls`,
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        head: input.branch,
        base: input.baseBranch,
        body: input.body,
        draft: input.draft ?? true,
      }),
    },
  );
  if (
    created.status === 201 &&
    created.body?.html_url &&
    isAllowedGithubPullUrl(created.body.html_url, input.repo)
  ) {
    return created.body.html_url;
  }

  const afterCreate = await findOpenPullRequest(input);
  if (afterCreate) return afterCreate;

  throw new Error(
    truncateSandboxText(
      `GitHub PR creation failed (${created.status}): ${created.body?.message ?? "unknown error"}`,
    ),
  );
}

export async function publishSandboxChanges(input: {
  owner: string;
  repo: string;
  branch: string;
  baseBranch: string;
  token: string;
  intention: string;
  endState: string;
  changes: PublishFileChange[];
  fetchFn?: FetchFn;
  updateExisting?: boolean;
  reusePullRequest?: boolean;
  draft?: boolean;
  screenshotLinks?: string[];
}): Promise<PublishResult> {
  const repo = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const token = input.token.trim();
  if (!token) {
    return {
      prUrl: null,
      note: "GitHub write access is missing, so the pull request was not opened.",
      commitSha: null,
      branch: input.branch,
    };
  }
  if (input.changes.length === 0) {
    return { prUrl: null, note: null, commitSha: null, branch: input.branch };
  }

  const fetchFn = input.fetchFn ?? fetch;
  const validated = input.changes.map((change) => ({
    ...change,
    path: assertPublishableRepoPath(change.path),
  }));

  const base = await resolveBaseCommit({
    fetchFn,
    token,
    repo,
    baseBranch: input.baseBranch,
    parentBranch: input.updateExisting ? input.branch : null,
  });

  const tree: Array<{
    path: string;
    mode: "100644" | "100755" | "120000";
    type: "blob";
    sha: string | null;
  }> = [];

  for (const change of validated) {
    const mode = change.mode ?? "100644";
    if (change.action === "delete") {
      tree.push({ path: change.path, mode, type: "blob", sha: null });
      continue;
    }
    const content = change.content ?? Buffer.alloc(0);
    const sha = await createBlob({ fetchFn, token, repo, content });
    tree.push({ path: change.path, mode, type: "blob", sha });
  }

  const createdTree = await githubJson<{ sha?: string; message?: string }>(
    fetchFn,
    token,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/git/trees`,
    {
      method: "POST",
      body: JSON.stringify({
        base_tree: base.treeSha,
        tree,
      }),
    },
  );
  const treeSha = createdTree.body?.sha?.trim() ?? "";
  if (
    (createdTree.status !== 201 && createdTree.status !== 200) ||
    !/^[0-9a-f]{40}$/i.test(treeSha)
  ) {
    throw new Error(
      truncateSandboxText(
        `GitHub tree creation failed (${createdTree.status}): ${createdTree.body?.message ?? "unknown error"}`,
      ),
    );
  }

  const message = sanitizeGitText(`BusyBoy: ${input.intention}`);
  const createdCommit = await githubJson<{ sha?: string; message?: string }>(
    fetchFn,
    token,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/git/commits`,
    {
      method: "POST",
      body: JSON.stringify({
        message,
        tree: treeSha,
        parents: [base.commitSha],
      }),
    },
  );
  const commitSha = createdCommit.body?.sha?.trim() ?? "";
  if (
    (createdCommit.status !== 201 && createdCommit.status !== 200) ||
    !/^[0-9a-f]{40}$/i.test(commitSha)
  ) {
    throw new Error(
      truncateSandboxText(
        `GitHub commit creation failed (${createdCommit.status}): ${createdCommit.body?.message ?? "unknown error"}`,
      ),
    );
  }

  await upsertBranchRef({
    fetchFn,
    token,
    repo,
    branch: input.branch,
    sha: commitSha,
    force: !input.updateExisting,
  });

  const title = sanitizeGitText(`BusyBoy: ${input.intention}`);
  const screenshotLinks = (input.screenshotLinks ?? []).filter(Boolean);
  const body = sanitizePrBody(
    [
      input.endState,
      "",
      "Changed files:",
      ...validated.map((change) => `- ${change.path}`),
      ...(screenshotLinks.length > 0
        ? ["", "Screenshots (sign in to BusyBoy to view):", ...screenshotLinks.map((link) => `- ${link}`)]
        : []),
    ].join("\n"),
  );
  const prUrl = await openOrReusePullRequest({
    fetchFn,
    token,
    repo,
    branch: input.branch,
    baseBranch: base.baseBranch,
    title,
    body: sanitizePrBody(
      [body, "", input.intention].filter(Boolean).join("\n"),
    ),
    draft: input.draft ?? true,
    reuseOnly: Boolean(input.reusePullRequest),
  });

  return { prUrl, note: null, commitSha, branch: input.branch };
}

export async function lookupPullRequestHead(input: {
  owner: string;
  repo: string;
  prNumber: number;
  token: string;
  fetchFn?: FetchFn;
}): Promise<{ branch: string; sha: string; url: string; draft: boolean } | null> {
  const repo = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fetchFn = input.fetchFn ?? fetch;
  const pull = await githubJson<{
    html_url?: string;
    draft?: boolean;
    head?: { ref?: string; sha?: string };
  }>(
    fetchFn,
    input.token,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/pulls/${input.prNumber}`,
  );
  const branch = pull.body?.head?.ref?.trim() ?? "";
  const sha = pull.body?.head?.sha?.trim() ?? "";
  const url = pull.body?.html_url?.trim() ?? "";
  if (pull.status !== 200 || !branch || !isAllowedGithubPullUrl(url, repo)) {
    return null;
  }
  return { branch, sha, url, draft: Boolean(pull.body?.draft) };
}

export async function markPullRequestReadyForReview(input: {
  owner: string;
  repo: string;
  prNumber: number;
  token: string;
  fetchFn?: FetchFn;
}): Promise<void> {
  const repo = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fetchFn = input.fetchFn ?? fetch;
  const pull = await githubJson<{ node_id?: string; draft?: boolean }>(
    fetchFn,
    input.token,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/pulls/${input.prNumber}`,
  );
  if (pull.status !== 200) {
    throw new Error(`Could not read pull request #${input.prNumber} before marking it ready`);
  }
  if (!pull.body?.draft) return;
  const nodeId = pull.body.node_id?.trim() ?? "";
  if (!nodeId) {
    throw new Error(`Pull request #${input.prNumber} is missing a node id`);
  }
  const response = await githubApiFetch(fetchFn, GITHUB_GRAPHQL, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${input.token}`,
      "Content-Type": "application/json",
      "User-Agent": "busyboy-alpha",
    },
    body: JSON.stringify({
      query:
        "mutation($pullRequestId:ID!){ markPullRequestReadyForReview(input:{pullRequestId:$pullRequestId}) { pullRequest { isDraft } } }",
      variables: { pullRequestId: nodeId },
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not mark pull request #${input.prNumber} ready for review`);
  }
}

export async function readFailedCheckLogs(input: {
  owner: string;
  repo: string;
  sha: string;
  token: string;
  fetchFn?: FetchFn;
}): Promise<string> {
  const repo = parseGithubRepoFullName(`${input.owner}/${input.repo}`);
  const fetchFn = input.fetchFn ?? fetch;
  const checks = await githubJson<{
    check_runs?: Array<{
      id?: number;
      name?: string;
      conclusion?: string | null;
      html_url?: string;
      details_url?: string;
      output?: { title?: string; summary?: string; text?: string };
    }>;
  }>(
    fetchFn,
    input.token,
    `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/commits/${input.sha}/check-runs`,
  );
  const failing = (checks.body?.check_runs ?? []).filter((check) =>
    ["failure", "timed_out", "cancelled", "action_required", "startup_failure"].includes(
      (check.conclusion ?? "").toLowerCase(),
    ),
  );
  const parts: string[] = [];
  for (const check of failing) {
    const summary = [check.name, check.output?.title, check.output?.summary, check.output?.text]
      .filter(Boolean)
      .join("\n");
    if (summary) parts.push(summary);
    const jobId = actionsJobIdFromCheck(check);
    if (jobId) {
      const logs = await githubApiFetch(
        fetchFn,
        `${GITHUB_API}/repos/${repo.owner}/${repo.repo}/actions/jobs/${jobId}/logs`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${input.token}`,
            "User-Agent": "busyboy-alpha",
          },
        },
      );
      if (logs.ok) {
        const text = truncateSandboxText(await logs.text(), 4_000);
        if (text.trim()) parts.push(text);
      }
    }
  }
  return parts.join("\n\n") || "CI failed, but GitHub returned no check logs.";
}

export function actionsJobIdFromCheck(check: {
  id?: number;
  html_url?: string;
  details_url?: string;
}): number | null {
  for (const url of [check.details_url, check.html_url]) {
    const match = url?.match(/\/actions\/runs\/\d+\/job\/(\d+)/i) ?? url?.match(/\/job\/(\d+)/i);
    const jobId = match?.[1] ? Number(match[1]) : NaN;
    if (Number.isInteger(jobId) && jobId > 0) return jobId;
  }
  return typeof check.id === "number" && check.id > 0 ? check.id : null;
}
