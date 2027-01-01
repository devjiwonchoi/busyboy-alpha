import fs from "node:fs";
import path from "node:path";
import { calendarDateInZone, DEFAULT_TIME_ZONE } from "../../src/lib/clock";
import { WEB_SEARCH_EVAL_CASES } from "./cases";

const USER_ID = "eval-web-search";

function loadLocalEnvFile() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function redactEvalSecrets(value: string): string {
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  let next = value.replace(/\u001b\[[0-9;]*m/g, "");
  if (key) next = next.split(key).join("[redacted]");
  return next
    .replace(/\bBearer\s+[A-Za-z0-9._\-+=\/]+/gi, "Bearer [redacted]")
    .replace(/\bvck_[A-Za-z0-9_\-]{8,}/g, "[redacted]");
}

function fail(message: string, error?: unknown): never {
  const detail =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : error != null
        ? String(error)
        : "";
  const text = redactEvalSecrets([message, detail].filter(Boolean).join("\n"));
  console.error(text);
  process.exit(1);
}

function currentDateNeedles(now = new Date()): string[] {
  const iso = calendarDateInZone(DEFAULT_TIME_ZONE, now);
  const [year, month, day] = iso.split("-");
  const monthNumber = String(Number(month));
  const dayNumber = String(Number(day));
  const english = new Intl.DateTimeFormat("en-US", {
    timeZone: DEFAULT_TIME_ZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(now);
  const englishShort = new Intl.DateTimeFormat("en-US", {
    timeZone: DEFAULT_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(now);
  return [
    iso,
    `${year}년 ${monthNumber}월 ${dayNumber}일`,
    `${year}년 ${month}월 ${day}일`,
    `${year}. ${monthNumber}. ${dayNumber}`,
    `${year}.${monthNumber}.${dayNumber}`,
    `${year}/${monthNumber}/${dayNumber}`,
    english,
    englishShort,
  ];
}

function replyUsesCurrentDate(reply: string): boolean {
  return currentDateNeedles().some((needle) => reply.includes(needle));
}

function normalizeCitedUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.hash === "#1" || /^#\d+$/.test(parsed.hash)) parsed.hash = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function inlineMarkdownLinks(reply: string): Array<{ label: string; url: string }> {
  const links: Array<{ label: string; url: string }> = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  for (const match of reply.matchAll(pattern)) {
    const label = match[1]?.trim() ?? "";
    const url = match[2]?.trim() ?? "";
    if (label && url) links.push({ label, url });
  }
  return links;
}

function replyCitesSearchUrl(reply: string, searchUrls: string[]): boolean {
  const allowed = new Set(
    searchUrls
      .map((url) => normalizeCitedUrl(url))
      .filter((url): url is string => Boolean(url)),
  );
  return inlineMarkdownLinks(reply).some((link) => {
    const cited = normalizeCitedUrl(link.url);
    return Boolean(cited && allowed.has(cited));
  });
}

function assertRealArticleUrls(urls: string[], caseId: string, reply: string) {
  if (urls.length === 0) {
    fail(`[${caseId}] web_search returned no article URLs. Reply:\n${reply}`);
  }
  const seen = new Set<string>();
  for (const url of urls) {
    if (!/^https?:\/\//i.test(url)) {
      fail(`[${caseId}] result URL is not http(s): ${url}`);
    }
    if (url.includes("#1") || /#\d+(?:$|[/?#])/.test(url)) {
      fail(`[${caseId}] result URL still has a numeric fragment: ${url}`);
    }
    if (seen.has(url)) {
      fail(`[${caseId}] duplicate result URL: ${url}`);
    }
    seen.add(url);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch (error) {
      fail(`[${caseId}] result URL is not parseable: ${url}`, error);
    }
    if (!parsed.hostname.includes(".")) {
      fail(`[${caseId}] result URL is not a public article host: ${url}`);
    }
  }
}

async function runCase(message: string, caseId: string, expectCurrentDate: boolean) {
  const { createScopedDb } = await import("../../src/lib/db/scoped");
  const { runMainRouter } = await import("../../src/lib/agent/main");
  const userId = `${USER_ID}-${caseId}`;
  const db = createScopedDb(userId);
  const inserted = await db.insertMessage({
    role: "user",
    kind: "user",
    content: message,
  });

  try {
    await runMainRouter(userId, inserted.id);
  } catch (error) {
    fail(`[${caseId}] main tool loop threw a provider error`, error);
  }

  const rows = await db.listMessages();
  const errorReply = [...rows].reverse().find((row) => row.kind === "error");
  if (errorReply) {
    fail(`[${caseId}] provider error:\n${errorReply.content}`);
  }

  const calledSearch = rows.some(
    (row) =>
      row.payload &&
      typeof row.payload === "object" &&
      (row.payload as { webSearch?: unknown; phase?: unknown }).webSearch === true,
  );
  if (!calledSearch) {
    fail(`[${caseId}] the model did not call web_search`);
  }

  const reply = [...rows].reverse().find((row) => row.kind === "assistant");
  if (!reply?.content?.trim()) {
    fail(`[${caseId}] the main loop produced no assistant reply`);
  }

  const sources = (reply.payload?.sources ?? []) as Array<{ title?: string; url?: string }>;
  const urls = sources
    .map((source) => source.url)
    .filter((url): url is string => typeof url === "string" && url.trim().length > 0);
  assertRealArticleUrls(urls, caseId, reply.content);

  if (expectCurrentDate && !replyUsesCurrentDate(reply.content)) {
    fail(
      `[${caseId}] reply did not use the current date ${calendarDateInZone(DEFAULT_TIME_ZONE)}:\n${reply.content}`,
    );
  }

  if (!replyCitesSearchUrl(reply.content, urls)) {
    fail(
      `[${caseId}] reply did not include an inline markdown link whose URL came from the search results:\n${reply.content}`,
    );
  }

  console.log(`[${caseId}] web_search ran with ${urls.length} unique article URLs`);
  for (const url of urls) console.log(`  ${url}`);
}

async function main() {
  loadLocalEnvFile();

  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (!apiKey) {
    fail(
      "Web search eval did not run. AI_GATEWAY_API_KEY is missing from the local environment.",
    );
  }

  process.env.BUSYBOY_AGENT_PROVIDER = "gateway";
  process.env.BUSYBOY_PGLITE_MEMORY = "1";
  process.env.DATABASE_URL = "";
  delete process.env.BUSYBOY_TEST_AUTH;
  delete process.env.VITEST;

  for (const evalCase of WEB_SEARCH_EVAL_CASES) {
    console.log(`[${evalCase.id}] ${evalCase.message}`);
    await runCase(evalCase.message, evalCase.id, evalCase.expectCurrentDate);
  }

  console.log("Web search eval passed.");
}

main().catch((error) => {
  fail("Web search eval failed with a provider error", error);
});
