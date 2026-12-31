import { isGithubMockEnabled, mockGithubFetch } from "./github-mock";

export const GITHUB_API = "https://api.github.com";
export const GITHUB_GRAPHQL = "https://api.github.com/graphql";

export function githubApiUrl(path: string): string {
  const trimmed = path.trim();
  if (trimmed.startsWith("https://api.github.com/") || trimmed === GITHUB_API) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    throw new Error("GitHub API requests must stay on api.github.com.");
  }
  return `${GITHUB_API}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

export async function githubApiFetch(
  fetchFn: typeof fetch,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  if (isGithubMockEnabled() && fetchFn === fetch && url.startsWith(GITHUB_API)) {
    return mockGithubFetch(url, init);
  }
  return fetchFn(url, init);
}
