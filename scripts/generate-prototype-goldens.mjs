#!/usr/bin/env node
/**
 * Capture prototype screenshots used as visual-regression goldens.
 * Serves design/prototype locally. Inter is loaded from the bot store font
 * when present; otherwise the live prototype is used.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const protoDir = path.join(root, "design/prototype");
const outDir = path.join(root, "e2e/visual/goldens");
const storeFont = "/cursor/stores/bot/busyboy-prototype/fonts/Inter-Variable.ttf";
const liveBase = process.env.PROTOTYPE_BASE_URL?.trim() || "";

const VIEWPORTS = [
  [390, 844],
  [768, 1024],
  [1280, 800],
];
const THEMES = ["light", "dark"];
const SCREENS = [
  ["chat", "/chat.html"],
  ["tasks", "/tasks.html"],
  ["detail", "/detail.html?id=setup-guide"],
  ["detail-verify", "/detail.html?id=pricing"],
  ["evidence", "/evidence.html?id=setup-guide&check=c2"],
  ["session", "/session.html?id=setup-guide&step=s2"],
  ["settings", "/settings.html?from=chat"],
  ["usage", "/usage.html"],
  ["memory", "/memory.html"],
  ["password", "/password.html"],
  ["gateway-key", "/key.html"],
];

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".ttf": "font/ttf",
  ".png": "image/png",
};

function serve(dir) {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent((req.url ?? "/").split("?")[0]);
    if (pathname === "/") pathname = "/index.html";
    if (!path.extname(pathname) && fs.existsSync(path.join(dir, `${pathname}.html`))) {
      pathname += ".html";
    }
    const file = path.join(dir, pathname);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function freezeAndMask(page) {
  await page.addStyleTag({
    content: `*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }`,
  });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const stamp =
      /\b\d{1,2}:\d{2}(?::\d{2})?\b|\b\d+\s*(s|m|h|d|sec|min|mins|hour|hours|day|days)\s+ago\b/i;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.textContent && stamp.test(node.textContent)) nodes.push(node);
    }
    for (const node of nodes) {
      const parent = node.parentElement;
      if (!parent) continue;
      parent.setAttribute("data-visual-mask", "timestamp");
      parent.style.color = "transparent";
      parent.style.background = "#ff00aa";
    }
  });
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const fontDir = path.join(protoDir, "fonts");
  if (fs.existsSync(storeFont)) {
    fs.mkdirSync(fontDir, { recursive: true });
    fs.copyFileSync(storeFont, path.join(fontDir, "Inter-Variable.ttf"));
  }

  let local = null;
  let base = liveBase.replace(/\/$/, "");
  if (!base) {
    if (!fs.existsSync(path.join(fontDir, "Inter-Variable.ttf"))) {
      base = "https://busyboy-prototype.vercel.app";
    } else {
      local = await serve(protoDir);
      base = local.base;
    }
  }

  const browser = await chromium.launch();
  let count = 0;
  for (const [width, height] of VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
      });
      for (const [name, route] of SCREENS) {
        const join = route.includes("?") ? "&" : "?";
        await page.goto(`${base}${route}${join}theme=${theme}`, { waitUntil: "load" });
        await page.waitForSelector(".app-shell");
        await freezeAndMask(page);
        await page.mouse.move(0, 0);
        await page.screenshot({
          path: path.join(outDir, `${name}-${width}-${theme}.png`),
        });
        count += 1;
      }
      await page.close();
    }
  }
  await browser.close();
  if (local) local.server.close();
  console.log(`wrote ${count} prototype goldens to ${outDir} from ${base}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
