import {
  BROWSER_PORT,
  DESKTOP_VIEWPORT,
  MAX_BROWSER_READ_CHARS,
  MOBILE_VIEWPORT,
  PREVIEW_PORT,
} from "./sandbox-security";

export const BROWSER_SERVER_SCRIPT = `const { chromium } = require("playwright");
const http = require("http");
const dns = require("dns").promises;
const { URL } = require("url");

const PORT = ${BROWSER_PORT};
const PREVIEW_PORT = ${PREVIEW_PORT};
const MAX_READ = ${MAX_BROWSER_READ_CHARS};
const MOBILE = ${JSON.stringify(MOBILE_VIEWPORT)};
const DESKTOP = ${JSON.stringify(DESKTOP_VIEWPORT)};
const SECRET = /(?:Bearer\\s+[A-Za-z0-9._\\-+=\\/]+|sk-[A-Za-z0-9_\\-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|xox[abprs]-[A-Za-z0-9-]{8,})/i;

let browser = null;
let page = null;
let viewport = "mobile";

function blockedAddress(host) {
  const value = String(host || "").toLowerCase().replace(/^\\[|\\]$/g, "");
  if (!value) return true;
  if (value === "localhost" || value.endsWith(".localhost") || value.endsWith(".local") || value.endsWith(".internal") || value.endsWith(".lan")) {
    return true;
  }
  if (value === "metadata.google.internal" || value === "metadata.goog") return true;
  if (value === "::1" || value === "::" || value === "0.0.0.0") return true;
  if (value.startsWith("fe80:") || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("ff")) return true;
  const mapped = value.match(/^::ffff:(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$/);
  if (mapped) return blockedAddress(mapped[1] + "." + mapped[2] + "." + mapped[3] + "." + mapped[4]);
  const ipv4 = value.match(/^(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

function samePreviewOrigin(parsed, previewRaw) {
  if (!previewRaw) return false;
  try {
    const preview = new URL(previewRaw);
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    const previewPort = preview.port || (preview.protocol === "https:" ? "443" : "80");
    return parsed.protocol === preview.protocol
      && parsed.hostname.toLowerCase() === preview.hostname.toLowerCase()
      && String(port) === String(previewPort);
  } catch {
    return false;
  }
}

async function allowedRequest(raw, allowLocalPreview, allowTestLocal, previewUrl) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (SECRET.test(raw)) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\\[|\\]$/g, "");
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    if ((host === "127.0.0.1" || host === "localhost") && String(port) === String(PREVIEW_PORT) && allowLocalPreview) {
      return true;
    }
    if ((host === "127.0.0.1" || host === "localhost") && allowTestLocal) {
      return true;
    }
    if (blockedAddress(host) || /^\\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
    const previewOk = samePreviewOrigin(parsed, previewUrl);
    if (!previewOk && blockedAddress(host)) return false;
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length || records.some((record) => blockedAddress(record.address))) return false;
    return previewOk || !blockedAddress(host);
  } catch {
    return false;
  }
}

function protectedPreview(url, title, text) {
  const haystack = [url, title, text].filter(Boolean).join("\\n").toLowerCase();
  return haystack.includes("vercel.com/login")
    || haystack.includes("vercel.com/sso")
    || haystack.includes("authentication required")
    || (haystack.includes("log in to vercel") && haystack.includes("deployment"));
}

async function ensurePage(nextViewport) {
  const size = nextViewport === "desktop" ? DESKTOP : MOBILE;
  viewport = nextViewport === "desktop" ? "desktop" : "mobile";
  if (!browser) {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }
  if (page) {
    await page.close().catch(() => {});
  }
  page = await browser.newPage({ viewport: size });
  const allowLocalPreview = process.env.BUSYBOY_BROWSER_ALLOW_PREVIEW === "1";
  const allowTestLocal = process.env.BUSYBOY_BROWSER_ALLOW_LOCAL === "1";
  const previewUrl = process.env.BUSYBOY_BROWSER_PREVIEW_URL || "";
  await page.route("**/*", async (route) => {
    const target = route.request().url();
    if (!(await allowedRequest(target, allowLocalPreview, allowTestLocal, previewUrl))) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  return page;
}

async function snapshot(includeShot) {
  if (!page) throw new Error("Open a page before using the browser");
  const url = page.url();
  const allowLocalPreview = process.env.BUSYBOY_BROWSER_ALLOW_PREVIEW === "1";
  const allowTestLocal = process.env.BUSYBOY_BROWSER_ALLOW_LOCAL === "1";
  const previewUrl = process.env.BUSYBOY_BROWSER_PREVIEW_URL || "";
  if (!(await allowedRequest(url, allowLocalPreview, allowTestLocal, previewUrl))) {
    return { ok: false, url, error: "URL host is not allowed" };
  }
  const title = await page.title();
  const text = (await page.locator("body").innerText().catch(() => "")).slice(0, MAX_READ);
  if (protectedPreview(url, title, text)) {
    return {
      ok: false,
      url,
      title,
      text,
      error: "This preview is protected by Vercel authentication. BusyBoy has no deployment-protection bypass, so the page cannot be opened. Do not try to sign in or approve SSO.",
    };
  }
  const result = { ok: true, url, title, text, viewport };
  if (includeShot) {
    const bytes = await page.screenshot({ fullPage: false, type: "png" });
    result.mediaType = "image/png";
    result.data = Buffer.from(bytes).toString("base64");
    result.width = viewport === "desktop" ? DESKTOP.width : MOBILE.width;
    result.height = viewport === "desktop" ? DESKTOP.height : MOBILE.height;
  }
  return result;
}

async function handle(body) {
  const action = body && body.action;
  if (action === "open") {
    const current = await ensurePage(body.viewport);
    const response = await current.goto(body.url, { waitUntil: "domcontentloaded", timeout: 30000 });
    const snap = await snapshot(false);
    if (!snap.ok) return snap;
    return { ...snap, status: response ? response.status() : null };
  }
  if (!page) throw new Error("Open a page before using the browser");
  if (action === "click") {
    await page.click(body.selector, { timeout: 10000 });
    return snapshot(false);
  }
  if (action === "type") {
    await page.fill(body.selector, body.text || "", { timeout: 10000 });
    return snapshot(false);
  }
  if (action === "read") {
    return snapshot(false);
  }
  if (action === "screenshot") {
    return snapshot(true);
  }
  throw new Error("Unknown browser action");
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }
  if (req.method !== "POST" || req.url !== "/action") {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const result = await handle(body);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (error) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: error && error.message ? error.message : String(error) }));
  }
});

server.listen(PORT, "127.0.0.1");

async function shutdown() {
  try { if (page) await page.close(); } catch {}
  try { if (browser) await browser.close(); } catch {}
  server.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
`;

export const BROWSER_CLIENT_SCRIPT = `const fs = require("fs");
const http = require("http");

const req = JSON.parse(fs.readFileSync("browser-req.json", "utf8"));
const payload = JSON.stringify(req);
const request = http.request({
  hostname: "127.0.0.1",
  port: ${BROWSER_PORT},
  path: "/action",
  method: "POST",
  headers: { "content-type": "application/json", "content-length": Buffer.byteLength(payload) },
}, (res) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => {
    fs.writeFileSync("browser-res.json", Buffer.concat(chunks));
  });
});
request.on("error", (error) => {
  fs.writeFileSync("browser-res.json", JSON.stringify({ ok: false, error: error.message }));
  process.exit(1);
});
request.write(payload);
request.end();
`;
