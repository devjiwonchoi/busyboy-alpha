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
const MAX_PARSE_CHARS = 1_000_000;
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
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 38) {
      out += value[index];
      continue;
    }
    const rest = value.slice(index, index + 6).toLowerCase();
    if (rest.startsWith("&nbsp;")) {
      out += " ";
      index += 5;
      continue;
    }
    if (rest.startsWith("&amp;")) {
      out += "&";
      index += 4;
      continue;
    }
    if (rest.startsWith("&lt;")) {
      out += "<";
      index += 3;
      continue;
    }
    if (rest.startsWith("&gt;")) {
      out += ">";
      index += 3;
      continue;
    }
    if (rest.startsWith("&quot;")) {
      out += '"';
      index += 5;
      continue;
    }
    if (rest.startsWith("&#39;")) {
      out += "'";
      index += 4;
      continue;
    }
    out += "&";
  }
  return out;
}

function isHeadingTag(name: string): boolean {
  return name.length === 2 && name.charCodeAt(0) === 104 && name.charCodeAt(1) >= 49 && name.charCodeAt(1) <= 54;
}

function collapseReadableText(value: string): string {
  let out = "";
  let pendingSpace = false;
  let pendingNewlines = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 10) {
      pendingSpace = false;
      pendingNewlines += 1;
      continue;
    }
    if (code === 9 || code === 13 || code === 32) {
      if (pendingNewlines === 0) pendingSpace = true;
      continue;
    }
    if (pendingNewlines > 0) {
      if (out.length > 0) out += pendingNewlines >= 2 ? "\n\n" : "\n";
      pendingNewlines = 0;
    } else if (pendingSpace && out.length > 0) {
      out += " ";
    }
    pendingSpace = false;
    out += value[index];
  }
  return out;
}

function isTagNameChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57)
  );
}

function readTag(
  html: string,
  start: number,
): { name: string; closing: boolean; end: number } | null {
  if (html.charCodeAt(start) !== 60) return null;
  let index = start + 1;
  let closing = false;
  if (html.charCodeAt(index) === 47) {
    closing = true;
    index += 1;
  }
  const nameStart = index;
  while (index < html.length && isTagNameChar(html.charCodeAt(index))) index += 1;
  if (index === nameStart) return null;
  const name = html.slice(nameStart, index).toLowerCase();
  while (index < html.length && html.charCodeAt(index) !== 62) index += 1;
  if (index >= html.length) return { name, closing, end: html.length };
  return { name, closing, end: index + 1 };
}

export function htmlToReadableText(html: string): { title: string; content: string } {
  const input = html.length > MAX_PARSE_CHARS ? html.slice(0, MAX_PARSE_CHARS) : html;
  let index = 0;
  let inTitle = false;
  let inHead = false;
  let skipName: string | null = null;
  const titleParts: string[] = [];
  const contentParts: string[] = [];

  const pushText = (text: string) => {
    if (!text) return;
    if (inTitle) titleParts.push(text);
    else if (!skipName && !inHead) contentParts.push(text);
  };

  while (index < input.length) {
    const nextTag = input.indexOf("<", index);
    if (nextTag === -1) {
      pushText(input.slice(index));
      break;
    }
    if (nextTag > index) pushText(input.slice(index, nextTag));
    if (input.startsWith("<!--", nextTag)) {
      const commentEnd = input.indexOf("-->", nextTag + 4);
      index = commentEnd === -1 ? input.length : commentEnd + 3;
      continue;
    }
    const tag = readTag(input, nextTag);
    if (!tag) {
      pushText("<");
      index = nextTag + 1;
      continue;
    }
    if (tag.end >= input.length && input.charCodeAt(input.length - 1) !== 62) {
      // Unterminated tag: drop the remainder instead of rescanning it.
      break;
    }
    index = tag.end;
    if (skipName) {
      if (tag.closing && tag.name === skipName) skipName = null;
      continue;
    }
    if (!tag.closing && (tag.name === "script" || tag.name === "style" || tag.name === "noscript")) {
      skipName = tag.name;
      continue;
    }
    if (tag.name === "head") {
      inHead = !tag.closing;
      continue;
    }
    if (tag.name === "title") {
      inTitle = !tag.closing;
      continue;
    }
    if (inHead) continue;
    if (
      tag.name === "br" ||
      (tag.closing &&
        (tag.name === "p" ||
          tag.name === "div" ||
          tag.name === "li" ||
          tag.name === "tr" ||
          tag.name === "section" ||
          tag.name === "article" ||
          isHeadingTag(tag.name)))
    ) {
      contentParts.push("\n");
    } else {
      contentParts.push(" ");
    }
  }

  const title = collapseReadableText(decodeHtmlEntities(titleParts.join("")));
  const content = collapseReadableText(decodeHtmlEntities(contentParts.join("")));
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
    const boundedBody =
      response.body.length > MAX_PARSE_CHARS
        ? response.body.slice(0, MAX_PARSE_CHARS)
        : response.body;
    const parsed = /html|xml/i.test(response.contentType ?? "text/html")
      ? htmlToReadableText(boundedBody)
      : { title: target.url.hostname, content: boundedBody.trim() };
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
