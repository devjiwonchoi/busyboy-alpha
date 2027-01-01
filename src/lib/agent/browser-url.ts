import { lookup } from "node:dns/promises";
import {
  assertPublicHttpUrl,
  hostnameLooksLikeIp,
  isBlockedIpAddress,
} from "../public-http-url";
import { PREVIEW_PORT } from "./sandbox-security";

export const BROWSER_PROTECTED_PREVIEW_ERROR =
  "This preview is protected by Vercel authentication. BusyBoy has no deployment-protection bypass, so the page cannot be opened. Do not try to sign in or approve SSO.";

const BLOCKED_SCHEMES = /^(file|data|javascript|chrome|chrome-extension|about|blob):/i;

export type BrowserUrlOptions = {
  allowLocalPreview?: boolean;
  allowTestLocal?: boolean;
};

function hostnameOf(url: URL): string {
  return url.hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

export function isLocalPreviewUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = hostnameOf(parsed);
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    return (
      (host === "127.0.0.1" || host === "localhost") &&
      port === String(PREVIEW_PORT)
    );
  } catch {
    return false;
  }
}

export function isTestLocalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = hostnameOf(parsed);
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

export function browserAllowsTestLocal(): boolean {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
    return false;
  }
  return (
    process.env.BUSYBOY_TEST_AUTH === "1" ||
    process.env.VITEST === "true" ||
    process.env.BUSYBOY_BROWSER_ALLOW_LOCAL === "1"
  );
}

export function assertBrowserUrlSync(
  raw: string,
  options: BrowserUrlOptions = {},
): URL {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    throw new Error("URL must be an absolute http or https address");
  }
  if (value.includes("\0") || BLOCKED_SCHEMES.test(value)) {
    throw new Error("URL scheme is not allowed");
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("URL must be an absolute http or https address");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL must be an absolute http or https address");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL cannot include credentials");
  }
  if (options.allowLocalPreview && isLocalPreviewUrl(parsed.toString())) {
    return parsed;
  }
  if (
    (options.allowTestLocal ?? browserAllowsTestLocal()) &&
    isTestLocalUrl(parsed.toString())
  ) {
    return parsed;
  }
  return assertPublicHttpUrl(parsed.toString());
}

export async function assertBrowserUrl(
  raw: string,
  options: BrowserUrlOptions = {},
): Promise<URL> {
  const parsed = assertBrowserUrlSync(raw, options);
  if (
    (options.allowLocalPreview && isLocalPreviewUrl(parsed.toString())) ||
    ((options.allowTestLocal ?? browserAllowsTestLocal()) &&
      isTestLocalUrl(parsed.toString()))
  ) {
    return parsed;
  }
  const host = hostnameOf(parsed);
  if (hostnameLooksLikeIp(host)) return parsed;
  const records = await lookup(host, { all: true, verbatim: true });
  if (records.length === 0 || records.some((record) => isBlockedIpAddress(record.address))) {
    throw new Error("URL host is not allowed");
  }
  return parsed;
}

export function isAllowedBrowserRequestUrl(
  raw: string,
  options: BrowserUrlOptions = {},
): boolean {
  try {
    assertBrowserUrlSync(raw, options);
    return true;
  } catch {
    return false;
  }
}

export function looksLikeProtectedPreview(input: {
  url?: string | null;
  title?: string | null;
  text?: string | null;
}): boolean {
  const haystack = [input.url, input.title, input.text]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  if (!haystack) return false;
  return (
    haystack.includes("vercel.com/login") ||
    haystack.includes("vercel.com/sso") ||
    haystack.includes("authentication required") ||
    (haystack.includes("log in to vercel") && haystack.includes("deployment"))
  );
}
