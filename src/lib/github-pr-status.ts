import "server-only";

import { parseGithubPullUrl, type CiState, type PrState } from "./task-result";
import { GITHUB_API, githubApiFetch } from "./github-api";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "busyboy-alpha",
  "X-GitHub-Api-Version": "2022-11-28",
} as const;

export type PullRequestStatus = {
  prUrl: string;
  prState: PrState;
  ciState: CiState;
  title: string | null;
  body: string | null;
  draft: boolean;
  headSha: string | null;
  headBranch: string | null;
  nodeId: string | null;
};

type FetchFn = typeof fetch;

function githubHeaders(token: string | null): HeadersInit {
  return {
    ...GITHUB_HEADERS,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function githubJson<T>(
  fetchFn: FetchFn,
  token: string | null,
  url: string,
): Promise<{ status: number; body: T | null }> {
  const response = await githubApiFetch(fetchFn, url, { headers: githubHeaders(token) });
  const body = (await response.json().catch(() => null)) as T | null;
  return { status: response.status, body };
}

function prStateFromPull(body: {
  state?: string;
  merged?: boolean;
  merged_at?: string | null;
} | null): PrState {
  if (!body) return "unknown";
  if (body.merged || body.merged_at) return "merged";
  if (body.state === "closed") return "closed";
  if (body.state === "open") return "open";
  return "unknown";
}

function ciStateFromChecks(
  checks: Array<{ status?: string; conclusion?: string | null }> | undefined,
): CiState {
  if (!checks || checks.length === 0) return "pending";
  const failing = checks.some((check) =>
    ["failure", "timed_out", "cancelled", "action_required", "startup_failure"].includes(
      (check.conclusion ?? "").toLowerCase(),
    ),
  );
  if (failing) return "failing";
  const pending = checks.some((check) => {
    const status = (check.status ?? "").toLowerCase();
    return status === "queued" || status === "in_progress" || status === "pending";
  });
  if (pending) return "pending";
  return "passing";
}

export async function readPullRequestStatus(input: {
  prUrl: string;
  token?: string | null;
  fetchFn?: FetchFn;
}): Promise<PullRequestStatus> {
  const parsed = parseGithubPullUrl(input.prUrl);
  if (!parsed) {
    return {
      prUrl: input.prUrl,
      prState: "unknown",
      ciState: "unknown",
      title: null,
      body: null,
      draft: false,
      headSha: null,
      headBranch: null,
      nodeId: null,
    };
  }

  const fetchFn = input.fetchFn ?? fetch;
  const token = input.token?.trim() || null;
  try {
    const pull = await githubJson<{
      state?: string;
      merged?: boolean;
      merged_at?: string | null;
      title?: string;
      body?: string;
      draft?: boolean;
      node_id?: string;
      head?: { sha?: string; ref?: string };
    }>(
      fetchFn,
      token,
      `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}`,
    );
    if (pull.status !== 200 || !pull.body) {
      return {
        prUrl: parsed.url,
        prState: "unknown",
        ciState: "unknown",
        title: null,
        body: null,
        draft: false,
        headSha: null,
        headBranch: null,
        nodeId: null,
      };
    }

    const sha = pull.body.head?.sha?.trim() ?? "";
    let ciState: CiState = "unknown";
    if (/^[0-9a-f]{40}$/i.test(sha)) {
      const checks = await githubJson<{
        check_runs?: Array<{ status?: string; conclusion?: string | null }>;
      }>(
        fetchFn,
        token,
        `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/commits/${sha}/check-runs`,
      );
      ciState =
        checks.status === 200
          ? ciStateFromChecks(checks.body?.check_runs)
          : "unknown";
    }

    return {
      prUrl: parsed.url,
      prState: prStateFromPull(pull.body),
      ciState,
      title: pull.body.title?.trim() || null,
      body: pull.body.body?.trim() || null,
      draft: Boolean(pull.body.draft),
      headSha: sha || null,
      headBranch: pull.body.head?.ref?.trim() || null,
      nodeId: pull.body.node_id?.trim() || null,
    };
  } catch {
    return {
      prUrl: parsed.url,
      prState: "unknown",
      ciState: "unknown",
      title: null,
      body: null,
      draft: false,
      headSha: null,
      headBranch: null,
      nodeId: null,
    };
  }
}
