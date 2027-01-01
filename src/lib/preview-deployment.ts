import "server-only";

import { parseGithubPullUrl } from "./task-result";
import { GITHUB_API, githubApiFetch } from "./github-api";
import { isPublicHttpUrl } from "./public-http-url";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "busyboy-alpha",
  "X-GitHub-Api-Version": "2022-11-28",
} as const;

type FetchFn = typeof fetch;

function githubHeaders(token: string | null): HeadersInit {
  return {
    ...GITHUB_HEADERS,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function publicPreviewUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || !isPublicHttpUrl(trimmed)) return null;
  return trimmed;
}

export async function readPullRequestPreviewUrl(input: {
  prUrl: string;
  headSha?: string | null;
  token?: string | null;
  fetchFn?: FetchFn;
}): Promise<string | null> {
  const parsed = parseGithubPullUrl(input.prUrl);
  if (!parsed) return null;
  const fetchFn = input.fetchFn ?? fetch;
  const sha = input.headSha?.trim() ?? "";
  if (sha) {
    try {
    const deployments = await githubApiFetch(
      fetchFn,
      `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/deployments?sha=${encodeURIComponent(sha)}&per_page=10`,
      { headers: githubHeaders(input.token ?? null) },
    );
    const rows = (await deployments.json().catch(() => [])) as Array<{
      id?: number;
      environment?: string;
    }>;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row.id) continue;
        const statuses = await githubApiFetch(
          fetchFn,
          `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/deployments/${row.id}/statuses?per_page=10`,
          { headers: githubHeaders(input.token ?? null) },
        );
        const statusRows = (await statuses.json().catch(() => [])) as Array<{
          state?: string;
          environment_url?: string;
          target_url?: string;
        }>;
        if (!Array.isArray(statusRows)) continue;
        for (const status of statusRows) {
          if ((status.state ?? "").toLowerCase() !== "success") continue;
          const url =
            publicPreviewUrl(status.environment_url) ??
            publicPreviewUrl(status.target_url);
          if (url) return url;
        }
      }
    }

    const checks = await githubApiFetch(
      fetchFn,
      `${GITHUB_API}/repos/${parsed.owner}/${parsed.repo}/commits/${sha}/check-runs`,
      { headers: githubHeaders(input.token ?? null) },
    );
    const checkBody = (await checks.json().catch(() => null)) as {
      check_runs?: Array<{
        name?: string;
        details_url?: string;
        html_url?: string;
        conclusion?: string | null;
      }>;
    } | null;
    for (const check of checkBody?.check_runs ?? []) {
      const name = (check.name ?? "").toLowerCase();
      if (!name.includes("vercel") && !name.includes("preview")) continue;
      const url =
        publicPreviewUrl(check.details_url) ?? publicPreviewUrl(check.html_url);
      if (url && !url.includes("github.com/")) return url;
    }
    } catch {
      return null;
    }
  }
  return null;
}
