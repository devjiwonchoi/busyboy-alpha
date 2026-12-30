function hostOf(value: string | null | undefined): string | null {
  const trimmed = value?.split(",")[0]?.trim().toLowerCase();
  return trimmed || null;
}

function urlHost(value: string): string | null {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

function allowedHosts(request: Request): Set<string> {
  const hosts = new Set<string>();
  const headerHost = hostOf(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );
  if (headerHost) hosts.add(headerHost);
  const requestHost = urlHost(request.url);
  if (requestHost) hosts.add(requestHost);
  const authUrl = process.env.BETTER_AUTH_URL?.trim();
  if (authUrl) {
    const authHost = urlHost(authUrl);
    if (authHost) hosts.add(authHost);
  }
  const vercelHost = hostOf(process.env.VERCEL_URL);
  if (vercelHost) hosts.add(vercelHost.replace(/^https?:\/\//, ""));
  return hosts;
}

function sourceHost(request: Request): string | null {
  const origin = request.headers.get("origin")?.trim();
  if (origin) return urlHost(origin);
  const referer = request.headers.get("referer")?.trim();
  if (referer) return urlHost(referer);
  return null;
}

/** Cookie-authenticated mutations must come from this app when a browser sends Origin/Referer. */
export function isTrustedMutationOrigin(request: Request): boolean {
  const source = sourceHost(request);
  if (!source) return true;
  return allowedHosts(request).has(source);
}
