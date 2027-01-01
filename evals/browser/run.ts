import fs from "node:fs";
import path from "node:path";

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
    process.env[key] = line.slice(eq + 1).trim();
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  loadLocalEnvFile();
  if (!process.env.AI_GATEWAY_API_KEY?.trim()) {
    fail("AI_GATEWAY_API_KEY is required for the browser eval.");
  }
  const { createLocalBrowserSession } = await import("../../src/lib/agent/browser-session");
  const session = createLocalBrowserSession({ allowTestLocal: false });
  try {
    const opened = await session.open({ url: "https://example.com", viewport: "mobile" });
    if (!opened.ok) fail(`browser_open failed: ${opened.error ?? "unknown error"}`);
    const page = await session.read();
    if (!page.text?.toLowerCase().includes("example")) {
      fail(`browser_read did not return the example page text:\n${page.text ?? ""}`);
    }
    const shot = await session.screenshot();
    if (!shot.ok || !shot.bytes?.byteLength) {
      fail(`browser_screenshot failed: ${shot.error ?? "missing image"}`);
    }
    console.log("browser eval opened example.com, read the page, and captured a screenshot");
  } finally {
    await session.close();
  }
}

void main();
