const READ_METHODS = new Set(["GET", "HEAD"]);
const MAX_REDIRECTS = 3;
const PASSTHROUGH_REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "accept-language",
  "if-none-match",
  "if-modified-since",
  "user-agent",
  "npm-command",
  "npm-session",
] as const;
const PASSTHROUGH_RESPONSE_HEADERS = [
  "cache-control",
  "content-type",
  "etag",
  "last-modified",
] as const;

export function isAllowedNpmProxyHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (!normalized || normalized.includes("/") || normalized.includes(":")) {
    return false;
  }
  return (
    normalized === "registry.npmjs.org" ||
    normalized === "registry.yarnpkg.com" ||
    normalized === "repo.yarnpkg.com" ||
    normalized.endsWith(".npmjs.org")
  );
}

function blocked(message = "blocked"): Response {
  return new Response(message, {
    status: 403,
    headers: { "content-type": "text/plain" },
  });
}

function safeRegistryUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!isAllowedNpmProxyHost(url.hostname)) return null;
  if (url.pathname.split("/").includes("..")) return null;
  return url;
}

function requestHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const name of PASSTHROUGH_REQUEST_HEADERS) {
    const value = source.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

function responseHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const name of PASSTHROUGH_RESPONSE_HEADERS) {
    const value = source.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

async function fetchRegistry(
  url: URL,
  method: string,
  headers: Headers,
  fetchFn: typeof fetch,
  redirectsLeft: number,
): Promise<Response> {
  const upstream = await fetchFn(url, {
    method,
    headers,
    redirect: "manual",
  });
  if (upstream.status < 300 || upstream.status >= 400) {
    return new Response(method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: responseHeaders(upstream.headers),
    });
  }
  const location = upstream.headers.get("location");
  if (!location || redirectsLeft <= 0) return blocked();
  const next = safeRegistryUrl(new URL(location, url).toString());
  if (!next) return blocked();
  return fetchRegistry(next, method, headers, fetchFn, redirectsLeft - 1);
}

/** Allow registry downloads and reject publish or other write methods. */
export async function handleSandboxNpmProxy(
  request: Request,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (!READ_METHODS.has(method)) return blocked();
  const target = safeRegistryUrl(request.url);
  if (!target) return blocked();
  return fetchRegistry(target, method, requestHeaders(request.headers), fetchFn, MAX_REDIRECTS);
}
