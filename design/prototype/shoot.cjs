/* Screenshots of every screen and key state at 390x844, 768x1024, 1280x800, light and dark.
   Usage: node shoot.cjs [baseUrl]   (no baseUrl = serves this folder locally) */
const { chromium } = require("/workspace/smoke/node_modules/playwright");
const path = require("path");
const fs = require("fs");
const { serve } = require("./serve.cjs");

const VPS = [[390, 844], [768, 1024], [1280, 800]];
const THEMES = ["light", "dark"];
const OUT = path.join(__dirname, "shots");

async function fresh(page, base, route, theme) {
  await page.goto(base + "/chat.html");
  await page.evaluate(() => localStorage.clear());
  const [pg, q] = route.split("?");
  await page.goto(base + "/" + pg + ".html?" + (q ? q + "&" : "") + "theme=" + theme);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

const STATES = [
  { name: "chat", route: "chat" },
  { name: "chat-top", route: "chat", run: async (p) => { await p.evaluate(() => { document.querySelector("[data-scroll]").scrollTop = 0; }); } },
  { name: "chat-reply", route: "chat", run: async (p) => { await p.click('[data-action-card] [data-reply]'); } },
  { name: "chat-after-skip", route: "chat", run: async (p) => { await p.click('[data-action-card] [data-skip]'); } },
  { name: "chat-plan-approved", route: "chat", run: async (p) => { await p.click('#plan-approval [data-option="0"]'); } },
  { name: "tasks", route: "tasks" },
  { name: "tasks-bottom", route: "tasks", run: async (p) => { await p.evaluate(() => { document.querySelector("[data-scroll]").scrollTop = 99999; }); } },
  { name: "tasks-filter-sheet", route: "tasks", run: async (p) => { await p.click("[data-filter]"); } },
  { name: "tasks-filtered", route: "tasks", run: async (p) => { await p.click("[data-filter]"); await p.click('[data-f-status="done"]'); await p.click('[data-filter-sheet] .btn-neutral'); } },
  { name: "tasks-row-menu", route: "tasks", run: async (p) => { await p.click('[data-row-more="dev-guide"]'); } },
  { name: "tasks-row-menu-done", route: "tasks", run: async (p) => { await p.click('[data-row-more="release"]'); } },
  { name: "tasks-right-click-menu", route: "tasks", run: async (p) => { await p.click('[data-task="gh-app"] .task-row', { button: "right" }); } },
  { name: "tasks-delete-confirm", route: "tasks", run: async (p) => { await p.click('[data-row-more="dev-guide"]'); await p.click('[data-delete]'); } },
  { name: "detail", route: "detail?id=setup-guide" },
  { name: "detail-bottom", route: "detail?id=setup-guide", run: async (p) => { await p.evaluate(() => { document.querySelector("[data-scroll]").scrollTop = 99999; }); } },
  { name: "detail-verify", route: "detail?id=pricing" },
  { name: "detail-done", route: "detail?id=release" },
  { name: "detail-failed", route: "detail?id=screenshot" },
  { name: "detail-menu", route: "detail?id=setup-guide", run: async (p) => { await p.click("[data-detail-more]"); } },
  { name: "detail-delete-confirm", route: "detail?id=setup-guide", run: async (p) => { await p.click("[data-detail-more]"); await p.click("[data-delete]"); } },
  { name: "evidence", route: "evidence?id=setup-guide&check=c2" },
  { name: "evidence-screenshot-open", route: "evidence?id=setup-guide&check=c2", run: async (p) => { await p.click("[data-shot]"); await p.click("[data-log]"); } },
  { name: "evidence-human-verify", route: "evidence?id=pricing&check=c2" },
  { name: "session", route: "session?id=setup-guide&step=s2" },
  { name: "settings", route: "settings?from=chat" },
  { name: "settings-bottom", route: "settings?from=chat", run: async (p) => { await p.evaluate(() => { document.querySelector("[data-scroll]").scrollTop = 99999; }); } },
  { name: "settings-tier-picker", route: "settings?from=chat", run: async (p) => { await p.click('[data-tier="advanced"]'); } },
  { name: "usage", route: "usage" },
  { name: "memory", route: "memory" },
  { name: "password", route: "password" },
  { name: "gateway-key", route: "key" },
];

(async () => {
  let base = process.argv[2];
  let local = null;
  if (!base) { local = await serve(__dirname); base = local.base; }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  let n = 0;
  for (const [w, h] of VPS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      for (const s of STATES) {
        await fresh(page, base, s.route, theme);
        if (s.run) { await s.run(page); await page.waitForTimeout(150); }
        await page.mouse.move(0, 0);
        await page.screenshot({ path: path.join(OUT, s.name + "-" + w + "-" + theme + ".png") });
        n++;
      }
      await page.close();
    }
  }
  await browser.close();
  if (local) local.server.close();
  console.log("wrote " + n + " screenshots to " + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
