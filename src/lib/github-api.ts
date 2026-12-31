import { isGithubMockEnabled, mockGithubFetch } from "./github-mock";

export const GITHUB_API = "https://api.github.com";
export const GITHUB_GRAPHQL = "https://api.github.com/graphql";

export function githubApiUrl(path: string): string {
  if (path.startsWith("http")) return path;
  return `${GITHUB_API}${path.startsWith("/") ? path : `/${path}`}`;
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
