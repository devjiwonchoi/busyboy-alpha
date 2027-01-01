import { lookup } from "node:dns/promises";
import { redactSecrets } from "../format-error";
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
  allowedPreviewUrl?: string;
};

function hostnameOf(url: URL): string {
  return url.hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function defaultPort(parsed: URL): string {
  return parsed.port || (parsed.protocol === "https:" ? "443" : "80");
}

export function urlContainsSecret(raw: string): boolean {
  return redactSecrets(raw) !== raw;
}

export function isLocalPreviewUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = hostnameOf(parsed);
    return (
      (host === "127.0.0.1" || host === "localhost") &&
      defaultPort(parsed) === String(PREVIEW_PORT)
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

export function isAllowlistedPreviewUrl(
  raw: string,
  allowedPreviewUrl: string | undefined,
): boolean {
  if (!allowedPreviewUrl?.trim()) return false;
  try {
    const target = new URL(raw);
    const preview = new URL(allowedPreviewUrl);
    if (target.username || target.password || preview.username || preview.password) {
      return false;
    }
    return (
      target.protocol === preview.protocol &&
      hostnameOf(target) === hostnameOf(preview) &&
      defaultPort(target) === defaultPort(preview)
    );
  } catch {
    return false;
  }
}

export function assertResolvedBrowserAddresses(addresses: string[]): void {
  if (
    addresses.length === 0 ||
    addresses.some((address) => isBlockedIpAddress(address))
  ) {
    throw new Error("URL host is not allowed");
  }
}

function allowsLocalException(parsed: URL, options: BrowserUrlOptions): boolean {
  if (options.allowLocalPreview && isLocalPreviewUrl(parsed.toString())) {
    return true;
  }
  return Boolean(
    (options.allowTestLocal ?? browserAllowsTestLocal()) &&
      isTestLocalUrl(parsed.toString()),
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
  if (urlContainsSecret(parsed.toString())) {
    throw new Error("URL cannot include secrets");
  }
  if (allowsLocalException(parsed, options)) {
    return parsed;
  }
  if (!options.allowedPreviewUrl?.trim()) {
    throw new Error("Browser navigation is limited to the pull request preview origin");
  }
  const preview = new URL(options.allowedPreviewUrl);
  if (preview.username || preview.password) {
    throw new Error("URL cannot include credentials");
  }
  if (!isAllowlistedPreviewUrl(parsed.toString(), preview.toString())) {
    throw new Error("Browser navigation is limited to the pull request preview origin");
  }
  if (allowsLocalException(preview, options)) {
    return parsed;
  }
  return assertPublicHttpUrl(parsed.toString());
}

export function previewUrlForPath(previewUrl: string, path: string): string {
  const trimmed = path.trim() || "/";
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("://")) {
    throw new Error("Preview path must stay on the preview origin");
  }
  const resolved = new URL(trimmed, previewUrl);
  if (!isAllowlistedPreviewUrl(resolved.toString(), previewUrl)) {
    throw new Error("Preview path must stay on the preview origin");
  }
  return resolved.toString();
}

export async function assertBrowserUrl(
  raw: string,
  options: BrowserUrlOptions = {},
): Promise<URL> {
  const parsed = assertBrowserUrlSync(raw, options);
  if (allowsLocalException(parsed, options)) {
    return parsed;
  }
  const host = hostnameOf(parsed);
  if (hostnameLooksLikeIp(host)) {
    assertResolvedBrowserAddresses([host]);
    return parsed;
  }
  const records = await lookup(host, { all: true, verbatim: true });
  assertResolvedBrowserAddresses(records.map((record) => record.address));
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
