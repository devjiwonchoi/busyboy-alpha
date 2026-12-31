import "server-only";

import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import {
  assertPublicHttpUrl,
  hostnameLooksLikeIp,
  isBlockedIpAddress,
} from "./public-http-url";

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 1_000_000;
const MAX_TEXT_CHARS = 20_000;
const REQUEST_TIMEOUT_MS = 8_000;
const ALLOWED_CONTENT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/xml",
  "text/xml",
];

export type PublicWebPage = {
  url: string;
  title: string;
  content: string;
};

type ResolvedTarget = {
  url: URL;
  address: string;
};

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function htmlToReadableText(html: string): { title: string; content: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeHtmlEntities(titleMatch?.[1] ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const content = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<head[\s\S]*?<\/head>/gi, " ")
      .replace(/<title[\s\S]*?<\/title>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { title, content };
}

function contentTypeAllowed(value: string | undefined): boolean {
  if (!value) return true;
  const type = value.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_CONTENT_TYPES.includes(type);
}

async function resolvePublicTarget(raw: string): Promise<ResolvedTarget> {
  const parsed = assertPublicHttpUrl(raw);
  const host = parsed.hostname.trim().toLowerCase();
  if (hostnameLooksLikeIp(host)) {
    if (isBlockedIpAddress(host)) throw new Error("URL host is not allowed");
    return { url: parsed, address: host.replace(/^\[|\]$/g, "") };
  }
  const records = await lookup(host, { all: true, verbatim: true });
  const publicRecord = records.find((record) => !isBlockedIpAddress(record.address));
  if (!publicRecord || records.some((record) => isBlockedIpAddress(record.address))) {
    throw new Error("URL host is not allowed");
  }
  return { url: parsed, address: publicRecord.address };
}

function requestPinned(
  target: ResolvedTarget,
): Promise<{ status: number; location: string | null; contentType: string | undefined; body: string }> {
  const lib = target.url.protocol === "https:" ? https : http;
  const family = target.address.includes(":") ? 6 : 4;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: target.url.protocol,
        hostname: target.url.hostname,
        servername: target.url.hostname,
        port: target.url.port || (target.url.protocol === "https:" ? 443 : 80),
        path: `${target.url.pathname}${target.url.search}`,
        method: "GET",
        headers: {
          Host: target.url.host,
          Accept:
            "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.1",
          "User-Agent": "BusyBoy/1.0",
        },
        lookup: (_hostname, options, callback) => {
          if (options.all) {
            callback(null, [{ address: target.address, family }]);
            return;
          }
          callback(null, target.address, family);
        },
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            req.destroy();
            reject(new Error("Web page is too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            location: typeof res.headers.location === "string" ? res.headers.location : null,
            contentType:
              typeof res.headers["content-type"] === "string"
                ? res.headers["content-type"]
                : undefined,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Web page request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

export async function fetchPublicWebPage(raw: string): Promise<PublicWebPage> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const target = await resolvePublicTarget(current);
    const response = await requestPinned(target);
    if (response.status >= 300 && response.status < 400) {
      if (!response.location) throw new Error("Web page redirect is missing a location");
      current = new URL(response.location, target.url).toString();
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error("Web page could not be read");
    }
    if (!contentTypeAllowed(response.contentType)) {
      throw new Error("Web page content type is not allowed");
    }
    const parsed = /html|xml/i.test(response.contentType ?? "text/html")
      ? htmlToReadableText(response.body)
      : { title: target.url.hostname, content: response.body.trim() };
    const content = parsed.content.slice(0, MAX_TEXT_CHARS);
    if (!content) throw new Error("Web page could not be read");
    return {
      url: target.url.toString(),
      title: parsed.title || target.url.hostname,
      content,
    };
  }
  throw new Error("Web page redirected too many times");
}
