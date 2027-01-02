import { spawn } from "node:child_process";
import http from "node:http";

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const port = Number(arg("--port"));
const readyPath = arg("--ready", "/");
const readyPort = Number(arg("--ready-port", String(port + 1000)));
if (!Number.isInteger(port) || port <= 0) {
  console.error("Usage: node scripts/e2e-dev-server.mjs --port <port> [--ready /] [--ready-port <port>]");
  process.exit(1);
}

const origin = `http://127.0.0.1:${port}`;
let warmed = false;

const readyServer = http.createServer((_req, res) => {
  res.statusCode = warmed ? 200 : 503;
  res.end(warmed ? "ok" : "warming");
});
readyServer.listen(readyPort, "127.0.0.1");

const child = spawn(
  "pnpm",
  ["dev", "--port", String(port), "--hostname", "127.0.0.1"],
  { stdio: "inherit", env: process.env },
);

async function waitFor(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status > 0 && response.status < 500) return;
    } catch {
      // Next is still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function warm(path) {
  const response = await fetch(`${origin}${path}`, { redirect: "manual" });
  await response.arrayBuffer().catch(() => undefined);
}

async function main() {
  await waitFor(`${origin}${readyPath}`, 110_000);
  // Compile chat delivery before Playwright starts. The failed-load 402 test
  // intercepts GET /api/messages, so the first POST would otherwise compile
  // inside the 8s live-notice window.
  await warm("/api/messages");
  await warm("/api/events");
  warmed = true;
}

main().catch((error) => {
  console.error(error);
  child.kill("SIGTERM");
  readyServer.close();
  process.exit(1);
});

function shutdown(signal) {
  readyServer.close();
  if (!child.killed) child.kill(signal);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
child.on("exit", (code, signal) => {
  readyServer.close();
  if (signal) process.exit(1);
  process.exit(code ?? 0);
});
