import {
  FORCE_CI_ALWAYS_FAIL,
  FORCE_CI_FAIL_THEN_PASS,
} from "./loop-model";

type MockCheck = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  details_url: string;
  output: { title: string; summary: string };
};

type MockPull = {
  number: number;
  html_url: string;
  title: string;
  body: string;
  state: "open" | "closed";
  merged: boolean;
  draft: boolean;
  head: { ref: string; sha: string; repo: { full_name: string } };
  base: { ref: string };
  node_id: string;
  reviews: Array<{ id: number; user: { login: string }; state: string; body: string }>;
  comments: Array<{
    id: number;
    user: { login: string };
    body: string;
    path: string;
    line: number | null;
  }>;
  threads: Array<{
    isResolved: boolean;
    comments: Array<{ body: string; path: string; author: { login: string } }>;
  }>;
};

type MockIssue = {
  number: number;
  title: string;
  body: string;
  state: string;
  html_url: string;
  user: { login: string };
  comments: Array<{ user: { login: string }; body: string }>;
};

type MockRepo = {
  owner: string;
  repo: string;
  defaultBranch: string;
  branches: Map<string, { sha: string; treeSha: string }>;
  pulls: Map<number, MockPull>;
  issues: Map<number, MockIssue>;
  nextPr: number;
  checks: Map<string, MockCheck[]>;
  commits: number;
};

type MockStore = {
  repos: Map<string, MockRepo>;
  nextCheckId: number;
};

const MAIN_SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MAIN_TREE = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function store(): MockStore {
  const globalStore = globalThis as typeof globalThis & {
    busyboyGithubMock?: MockStore;
  };
  globalStore.busyboyGithubMock ??= { repos: new Map(), nextCheckId: 1 };
  return globalStore.busyboyGithubMock;
}

export function isGithubMockEnabled(): boolean {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
    return false;
  }
  return process.env.BUSYBOY_GITHUB_MOCK === "1";
}

export function resetGithubMock(): void {
  const globalStore = globalThis as typeof globalThis & {
    busyboyGithubMock?: MockStore;
  };
  globalStore.busyboyGithubMock = { repos: new Map(), nextCheckId: 1 };
}

function repoKey(owner: string, repo: string): string {
  return `${owner}/${repo}`;
}

function ensureRepo(owner: string, repo: string): MockRepo {
  const key = repoKey(owner, repo);
  const current = store().repos.get(key);
  if (current) return current;
  const created: MockRepo = {
    owner,
    repo,
    defaultBranch: "main",
    branches: new Map([["main", { sha: MAIN_SHA, treeSha: MAIN_TREE }]]),
    pulls: new Map(),
    issues: new Map(),
    nextPr: 1,
    checks: new Map(),
    commits: 0,
  };
  store().repos.set(key, created);
  return created;
}

function shaFor(n: number, prefix: string): string {
  return `${prefix}${n.toString(16)}`.padEnd(40, "0").slice(0, 40);
}

function ciPolicy(text: string): "pass" | "fail" | "fail_then_pass" {
  if (text.includes(FORCE_CI_ALWAYS_FAIL)) return "fail";
  if (text.includes(FORCE_CI_FAIL_THEN_PASS)) return "fail_then_pass";
  return "pass";
}

function setChecks(repo: MockRepo, sha: string, pull: MockPull | undefined) {
  const text = `${pull?.title ?? ""}\n${pull?.body ?? ""}`;
  const policy = ciPolicy(text);
  const failing =
    policy === "fail" || (policy === "fail_then_pass" && repo.commits <= 1);
  const id = store().nextCheckId;
  store().nextCheckId += 1;
  const jobUrl = `https://github.com/${repo.owner}/${repo.repo}/actions/runs/1/job/${id}`;
  repo.checks.set(sha, [
    {
      id,
      name: "quality",
      status: "completed",
      conclusion: failing ? "failure" : "success",
      html_url: jobUrl,
      details_url: jobUrl,
      output: {
        title: failing ? "quality failed" : "quality passed",
        summary: failing
          ? "Unit test expected the existing branch to stay in place."
          : "All checks passed.",
      },
    },
  ]);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseRepoPath(pathname: string): {
  owner: string;
  repo: string;
  rest: string;
} | null {
  const match = pathname.match(/^\/repos\/([^/]+)\/([^/]+)(?:\/(.*))?$/);
  if (!match?.[1] || !match[2]) return null;
  return { owner: match[1], repo: match[2], rest: match[3] ?? "" };
}

export function setGithubMockDefaultBranch(input: {
  owner?: string;
  repo?: string;
  branch: string;
}): void {
  const owner = input.owner ?? "devjiwonchoi";
  const repoName = input.repo ?? "busyboy-alpha";
  const repo = ensureRepo(owner, repoName);
  repo.defaultBranch = input.branch;
  if (!repo.branches.has(input.branch)) {
    repo.branches.set(input.branch, { sha: MAIN_SHA, treeSha: MAIN_TREE });
  }
}

export function seedGithubMockPull(input: {
  owner?: string;
  repo?: string;
  number: number;
  branch: string;
  title?: string;
  body?: string;
  draft?: boolean;
  headRepo?: string;
}): MockPull {
  const owner = input.owner ?? "devjiwonchoi";
  const repoName = input.repo ?? "busyboy-alpha";
  const repo = ensureRepo(owner, repoName);
  const existing = repo.pulls.get(input.number);
  if (existing) return existing;
  const sha = shaFor(input.number + 10, "d");
  repo.branches.set(input.branch, { sha, treeSha: shaFor(input.number + 20, "e") });
  const pull: MockPull = {
    number: input.number,
    html_url: `https://github.com/${owner}/${repoName}/pull/${input.number}`,
    title: input.title ?? `Existing PR #${input.number}`,
    body: input.body ?? "Existing pull request",
    state: "open",
    merged: false,
    draft: input.draft ?? false,
    head: {
      ref: input.branch,
      sha,
      repo: { full_name: input.headRepo ?? `${owner}/${repoName}` },
    },
    base: { ref: "main" },
    node_id: `PR_mock_${input.number}`,
    reviews: [
      {
        id: input.number * 10,
        user: { login: "reviewer" },
        state: "COMMENTED",
        body: "Please keep the existing branch and address the failing check.",
      },
    ],
    comments: [
      {
        id: input.number * 10 + 1,
        user: { login: "reviewer" },
        body: "This still needs a follow-up on the same branch.",
        path: "README.md",
        line: 1,
      },
    ],
    threads: [
      {
        isResolved: false,
        comments: [
          {
            body: "Unresolved review thread on README.md",
            path: "README.md",
            author: { login: "reviewer" },
          },
        ],
      },
    ],
  };
  repo.pulls.set(input.number, pull);
  repo.nextPr = Math.max(repo.nextPr, input.number + 1);
  setChecks(repo, sha, pull);
  return pull;
}

export function markGithubMockPullMerged(input: {
  owner?: string;
  repo?: string;
  number: number;
  merged: boolean;
}): MockPull | null {
  const repo = ensureRepo(
    input.owner ?? "devjiwonchoi",
    input.repo ?? "busyboy-alpha",
  );
  const pull = repo.pulls.get(input.number);
  if (!pull) return null;
  pull.state = "closed";
  pull.merged = input.merged;
  return pull;
}

export function listGithubMockPulls(owner = "devjiwonchoi", repo = "busyboy-alpha") {
  return [...ensureRepo(owner, repo).pulls.values()];
}

export function seedGithubMockIssue(input: {
  owner?: string;
  repo?: string;
  number: number;
  title?: string;
  body?: string;
}): MockIssue {
  const owner = input.owner ?? "devjiwonchoi";
  const repoName = input.repo ?? "busyboy-alpha";
  const repo = ensureRepo(owner, repoName);
  const existing = repo.issues.get(input.number);
  if (existing) return existing;
  const issue: MockIssue = {
    number: input.number,
    title: input.title ?? `Issue #${input.number}`,
    body: input.body ?? "Please fix the documented behavior.",
    state: "open",
    html_url: `https://github.com/${owner}/${repoName}/issues/${input.number}`,
    user: { login: "reporter" },
    comments: [{ user: { login: "reporter" }, body: "Reproduced on main." }],
  };
  repo.issues.set(input.number, issue);
  return issue;
}

export async function mockGithubFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const parsed = new URL(url);
  const method = (init?.method ?? "GET").toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  const mockRepo = {
    full_name: "devjiwonchoi/busyboy-alpha",
    permissions: { pull: true, push: true, admin: false },
  };

  if (
    parsed.hostname === "github.com" &&
    parsed.pathname === "/login/oauth/access_token" &&
    method === "POST"
  ) {
    return json(200, { access_token: "ghu_mock_user_token", token_type: "bearer" });
  }

  if (parsed.pathname === "/user" && method === "GET") {
    return json(200, { id: 1001, login: "e2e-github" });
  }

  if (parsed.pathname === "/user/installations" && method === "GET") {
    return json(200, { installations: [{ id: 42 }] });
  }

  const userInstallRepos = parsed.pathname.match(
    /^\/user\/installations\/([0-9]{1,20})\/repositories$/,
  );
  if (userInstallRepos?.[1] && method === "GET") {
    return json(200, { repositories: [mockRepo] });
  }

  const appInstallation = parsed.pathname.match(/^\/app\/installations\/([0-9]{1,20})$/);
  if (appInstallation?.[1] && method === "GET") {
    return json(200, {
      id: Number(appInstallation[1]),
      account: { login: "e2e-github", type: "User" },
    });
  }

  const accessTokens = parsed.pathname.match(
    /^\/app\/installations\/([0-9]{1,20})\/access_tokens$/,
  );
  if (accessTokens?.[1] && method === "POST") {
    return json(201, { token: "ghs_mock_token" });
  }

  if (parsed.pathname === "/search/code" && method === "GET") {
    return json(200, {
      items: [
        {
          path: "README.md",
          repository: { full_name: "devjiwonchoi/busyboy-alpha" },
          text_matches: [{ fragment: "BusyBoy mock README" }],
        },
      ],
    });
  }

  if (parsed.pathname === "/graphql" && method === "POST") {
    const query = String(body?.query ?? "");
    if (query.includes("reviewThreads")) {
      const owner = String(body?.variables?.owner ?? "devjiwonchoi");
      const repoName = String(body?.variables?.repo ?? "busyboy-alpha");
      const number = Number(body?.variables?.number ?? 0);
      const pull = ensureRepo(owner, repoName).pulls.get(number);
      return json(200, {
        data: {
          repository: {
            pullRequest: {
              reviewThreads: { nodes: pull?.threads ?? [] },
            },
          },
        },
      });
    }
    const pullId = String(body?.variables?.pullRequestId ?? "");
    for (const repo of store().repos.values()) {
      for (const pull of repo.pulls.values()) {
        if (pull.node_id === pullId || query.includes(pull.node_id)) {
          pull.draft = false;
          return json(200, {
            data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } },
          });
        }
      }
    }
    const numberMatch = query.match(/pull\/(\d+)/) ?? pullId.match(/(\d+)/);
    if (numberMatch) {
      const repo = ensureRepo("devjiwonchoi", "busyboy-alpha");
      const pull = repo.pulls.get(Number(numberMatch[1]));
      if (pull) {
        pull.draft = false;
        return json(200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } },
        });
      }
    }
    return json(200, { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
  }

  const repoPath = parseRepoPath(parsed.pathname);
  if (!repoPath) {
    return json(404, { message: `mock github missing ${method} ${parsed.pathname}` });
  }
  const repo = ensureRepo(repoPath.owner, repoPath.repo);

  if (repoPath.rest === "" && method === "GET") {
    return json(200, { default_branch: repo.defaultBranch });
  }

  if (repoPath.rest.startsWith("git/trees/") && method === "GET") {
    return json(200, {
      tree: [
        { path: "README.md", type: "blob", size: 32 },
        { path: "AGENTS.md", type: "blob", size: 32 },
        { path: "package.json", type: "blob", size: 32 },
      ],
    });
  }

  const contentsMatch = repoPath.rest.match(/^contents\/(.+)$/);
  if (contentsMatch?.[1] && method === "GET") {
    const filePath = decodeURIComponent(contentsMatch[1]);
    const content =
      filePath === "README.md"
        ? "# busyboy-alpha\n"
        : filePath === "AGENTS.md"
          ? "# BusyBoy alpha\n"
          : filePath === "package.json"
            ? "{ \"name\": \"busyboy-alpha\" }\n"
            : `# ${filePath}\n`;
    return json(200, {
      type: "file",
      encoding: "base64",
      size: content.length,
      content: Buffer.from(content, "utf8").toString("base64"),
    });
  }

  const refMatch = repoPath.rest.match(/^git\/ref\/heads\/(.+)$/);
  if (refMatch?.[1] && method === "GET") {
    const branch = decodeURIComponent(refMatch[1]);
    const head = repo.branches.get(branch);
    if (!head) return json(404, { message: "Not Found" });
    return json(200, { object: { sha: head.sha } });
  }

  const commitMatch = repoPath.rest.match(/^git\/commits\/([0-9a-f]{40})$/i);
  if (commitMatch?.[1] && method === "GET") {
    for (const head of repo.branches.values()) {
      if (head.sha === commitMatch[1]) {
        return json(200, { sha: head.sha, tree: { sha: head.treeSha } });
      }
    }
    return json(200, { sha: commitMatch[1], tree: { sha: MAIN_TREE } });
  }

  if (repoPath.rest === "git/blobs" && method === "POST") {
    repo.commits += 0;
    return json(201, { sha: shaFor(repo.commits + 30, "c") });
  }
  if (repoPath.rest === "git/trees" && method === "POST") {
    return json(201, { sha: shaFor(repo.commits + 40, "f") });
  }
  if (repoPath.rest === "git/commits" && method === "POST") {
    repo.commits += 1;
    const sha = shaFor(repo.commits + 50, "1");
    return json(201, { sha });
  }
  if (repoPath.rest === "git/refs" && method === "POST") {
    const ref = String(body?.ref ?? "");
    const branch = ref.replace(/^refs\/heads\//, "");
    const sha = String(body?.sha ?? "");
    repo.branches.set(branch, { sha, treeSha: shaFor(repo.commits + 40, "f") });
    const pull = [...repo.pulls.values()].find((row) => row.head.ref === branch);
    if (pull) {
      pull.head.sha = sha;
      setChecks(repo, sha, pull);
    }
    return json(201, { ref, object: { sha } });
  }
  const updateRef = repoPath.rest.match(/^git\/refs\/heads\/(.+)$/);
  if (updateRef?.[1] && method === "PATCH") {
    const branch = decodeURIComponent(updateRef[1]);
    const sha = String(body?.sha ?? "");
    repo.branches.set(branch, { sha, treeSha: shaFor(repo.commits + 40, "f") });
    const pull = [...repo.pulls.values()].find((row) => row.head.ref === branch);
    if (pull) {
      pull.head.sha = sha;
      setChecks(repo, sha, pull);
    }
    return json(200, { ref: `refs/heads/${branch}`, object: { sha } });
  }

  if (repoPath.rest === "pulls" && method === "POST") {
    const branch = String(body?.head ?? "");
    const existing = [...repo.pulls.values()].find(
      (row) => row.head.ref === branch && row.state === "open",
    );
    if (existing) {
      return json(422, { message: "A pull request already exists for this branch." });
    }
    const number = repo.nextPr;
    repo.nextPr += 1;
    const sha = repo.branches.get(branch)?.sha ?? shaFor(number + 50, "1");
    const pull: MockPull = {
      number,
      html_url: `https://github.com/${repo.owner}/${repo.repo}/pull/${number}`,
      title: String(body?.title ?? "BusyBoy change"),
      body: String(body?.body ?? ""),
      state: "open",
      merged: false,
      draft: Boolean(body?.draft),
      head: {
        ref: branch,
        sha,
        repo: { full_name: `${repo.owner}/${repo.repo}` },
      },
      base: { ref: String(body?.base ?? "main") },
      node_id: `PR_mock_${number}`,
      reviews: [],
      comments: [],
      threads: [],
    };
    repo.pulls.set(number, pull);
    setChecks(repo, sha, pull);
    return json(201, pull);
  }

  if (repoPath.rest === "pulls" && method === "GET") {
    const head = parsed.searchParams.get("head") ?? "";
    const branch = head.includes(":") ? head.split(":")[1] : head;
    const rows = [...repo.pulls.values()].filter(
      (row) => row.state === "open" && (!branch || row.head.ref === branch),
    );
    return json(200, rows);
  }

  const pullReviews = repoPath.rest.match(/^pulls\/(\d+)\/reviews$/);
  if (pullReviews?.[1] && method === "GET") {
    const pull = repo.pulls.get(Number(pullReviews[1]));
    if (!pull) return json(404, { message: "Not Found" });
    return json(200, pull.reviews);
  }
  const pullComments = repoPath.rest.match(/^pulls\/(\d+)\/comments$/);
  if (pullComments?.[1] && method === "GET") {
    const pull = repo.pulls.get(Number(pullComments[1]));
    if (!pull) return json(404, { message: "Not Found" });
    return json(200, pull.comments);
  }

  const issueMatch = repoPath.rest.match(/^issues\/(\d+)$/);
  if (issueMatch?.[1] && method === "GET") {
    const number = Number(issueMatch[1]);
    const issue = repo.issues.get(number);
    if (issue) return json(200, issue);
    const pull = repo.pulls.get(number);
    if (pull) {
      return json(200, {
        number: pull.number,
        title: pull.title,
        body: pull.body,
        state: pull.state,
        html_url: pull.html_url,
        user: { login: "busyboy" },
        pull_request: { url: pull.html_url },
      });
    }
    return json(404, { message: "Not Found" });
  }
  const issueComments = repoPath.rest.match(/^issues\/(\d+)\/comments$/);
  if (issueComments?.[1] && method === "GET") {
    const issue = repo.issues.get(Number(issueComments[1]));
    return json(200, issue?.comments ?? []);
  }

  const pullMatch = repoPath.rest.match(/^pulls\/(\d+)$/);
  if (pullMatch?.[1] && method === "GET") {
    const pull = repo.pulls.get(Number(pullMatch[1]));
    if (!pull) return json(404, { message: "Not Found" });
    return json(200, pull);
  }
  if (pullMatch?.[1] && method === "PATCH") {
    const pull = repo.pulls.get(Number(pullMatch[1]));
    if (!pull) return json(404, { message: "Not Found" });
    if (typeof body?.draft === "boolean") pull.draft = body.draft;
    if (typeof body?.title === "string") pull.title = body.title;
    if (typeof body?.body === "string") pull.body = body.body;
    return json(200, pull);
  }

  const checksMatch = repoPath.rest.match(/^commits\/([0-9a-f]{40})\/check-runs$/i);
  if (checksMatch?.[1] && method === "GET") {
    return json(200, { check_runs: repo.checks.get(checksMatch[1]) ?? [] });
  }

  const jobLogs = repoPath.rest.match(/^actions\/jobs\/(\d+)\/logs$/);
  if (jobLogs?.[1] && method === "GET") {
    for (const checks of repo.checks.values()) {
      const check = checks.find((row) => String(row.id) === jobLogs[1]);
      if (check) {
        return new Response(check.output.summary, { status: 200 });
      }
    }
    return new Response("No logs", { status: 404 });
  }

  const checkRun = repoPath.rest.match(/^check-runs\/(\d+)$/);
  if (checkRun?.[1] && method === "GET") {
    for (const checks of repo.checks.values()) {
      const check = checks.find((row) => String(row.id) === checkRun[1]);
      if (check) return json(200, check);
    }
  }

  return json(404, { message: `mock github unhandled ${method} ${parsed.pathname}` });
}
