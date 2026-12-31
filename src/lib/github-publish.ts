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

const GITHUB_API = "https://api.github.com";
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
  const response = await fetchFn(url, {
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
}): Promise<{ commitSha: string; treeSha: string; baseBranch: string }> {
  const repoInfo = await githubJson<{ default_branch?: string }>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}`,
  );
  const defaultBranch =
    repoInfo.body?.default_branch?.trim() || input.baseBranch || "main";
  const baseBranch = /^[A-Za-z0-9._/-]+$/.test(defaultBranch) && !defaultBranch.includes("..")
    ? defaultBranch
    : "main";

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
  return { commitSha, treeSha, baseBranch };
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
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/git/refs/heads/${input.branch}`,
    {
      method: "PATCH",
      body: JSON.stringify({ sha: input.sha, force: true }),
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

async function openOrReusePullRequest(input: {
  fetchFn: FetchFn;
  token: string;
  repo: GithubRepoRef;
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
}): Promise<string> {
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

  const existing = await githubJson<Array<{ html_url?: string }>>(
    input.fetchFn,
    input.token,
    `${GITHUB_API}/repos/${input.repo.owner}/${input.repo.repo}/pulls?head=${encodeURIComponent(`${input.repo.owner}:${input.branch}`)}&state=open`,
  );
  const reused = existing.body?.[0]?.html_url ?? "";
  if (existing.status === 200 && isAllowedGithubPullUrl(reused, input.repo)) {
    return reused;
  }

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
    body,
  });

  return { prUrl, note: null, commitSha, branch: input.branch };
}
