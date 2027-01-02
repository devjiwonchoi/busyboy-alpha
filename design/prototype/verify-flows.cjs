/* Click-through of every prototype flow on a deployed (or local) URL at 390, 768, 1280.
   Usage: node verify-flows.cjs https://busyboy-prototype.vercel.app */
const { chromium } = require("/workspace/smoke/node_modules/playwright");
const base = (process.argv[2] || "http://127.0.0.1:" + require("fs").readFileSync("/tmp/proto-port", "utf8").trim()).replace(/\/$/, "");
const VPS = [[390, 844], [768, 1024], [1280, 800]];
let pass = 0, fail = 0;
const out = [];
function ok(cond, label, w) { if (cond) { pass++; out.push("PASS " + w + " " + label); } else { fail++; out.push("FAIL " + w + " " + label); } }

(async () => {
  const browser = await chromium.launch();
  for (const [w, h] of VPS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    const go = async (path) => { await p.goto(base + path); await p.waitForSelector(".app-shell"); await p.waitForSelector(".app-shell", { timeout: 15000 }); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150); };
    const screen = async () => { await p.waitForSelector(".app-shell", { timeout: 15000 }); return p.evaluate(() => document.querySelector(".app-shell").dataset.screen); };
    await go("/");
    await p.evaluate(() => localStorage.clear());
    await go("/");
    ok((await screen()) === "chat", "root opens Chat", w);

    // gear -> settings, back -> chat
    await p.click('[aria-label="Settings"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "settings", "gear opens Settings", w);
    await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "chat", "Settings back returns to Chat", w);

    // bottom nav -> tasks
    await p.click('.nav-item[aria-label="Tasks"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "tasks", "bottom nav opens Tasks", w);
    await p.click('[aria-label="Settings"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await p.textContent("[data-back]")).includes("Tasks"), "Settings back label is Tasks when opened from Tasks", w);
    await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);

    // filter sheet
    await p.click("[data-filter]");
    ok(await p.isVisible("[data-filter-sheet]"), "filter icon opens filter sheet", w);
    await p.click('[data-f-status="done"]');
    ok(await p.isVisible("[data-filter-sheet]"), "filter sheet stays open after choosing a status", w);
    await p.click('[data-filter-sheet] .btn-neutral');
    const groups = await p.$$eval("[data-group]", (els) => els.map((e) => e.dataset.group));
    ok(groups.length === 1 && groups[0] === "done", "status filter shows only Done (" + groups.join(",") + ")", w);
    await p.click("[data-filter]"); await p.click("[data-f-clear]"); await p.click('[data-filter-sheet] .btn-neutral');
    ok((await p.$$("[data-group]")).length >= 5, "Clear restores all groups", w);
    await p.click("[data-filter]"); await p.click('[data-f-project="site"]'); await p.click('[data-filter-sheet] .btn-neutral');
    const metas = await p.$$eval(".task-item .t-meta", (els) => els.map((e) => e.textContent));
    ok(metas.length > 0 && metas.every((m) => m === "marketing-site"), "project filter shows only marketing-site rows", w);
    await p.click("[data-filter]"); await p.click("[data-f-clear]"); await p.click('[data-filter-sheet] .btn-neutral');

    // row ... menu
    await p.click('[data-row-more="dev-guide"]');
    ok(await p.isVisible('.menu [data-cancel="dev-guide"]') && await p.isVisible('.menu [data-delete="dev-guide"]'), "row ⋯ opens menu with Cancel and Delete", w);
    await p.keyboard.press("Escape");
    await p.click('[data-row-more="release"]');
    ok(!(await p.$('.menu [data-cancel]')) && await p.isVisible('.menu [data-delete="release"]'), "done row menu shows Delete only", w);
    await p.keyboard.press("Escape");
    // right-click (desktop pointer) opens same menu at every width
    await p.click('[data-task="gh-app"] .task-row', { button: "right" });
    ok(await p.isVisible('.menu [data-delete="gh-app"]'), "right-click on a row opens the same menu", w);
    await p.click('.menu [data-cancel="gh-app"]'); await p.waitForTimeout(150);
    ok(await p.isVisible('[data-group="canceled"] [data-task="gh-app"]'), "Cancel moves the task to Canceled", w);
    // delete with confirm
    await p.click('[data-row-more="daily"]'); await p.click('.menu [data-delete="daily"]');
    ok(await p.isVisible('[role="dialog"] [data-delete-confirm="daily"]'), "Delete opens confirm dialog", w);
    await p.click('[role="dialog"] [data-close]:not(.scrim)');
    ok(await p.isVisible('[data-task="daily"]'), "Keep keeps the task", w);
    await p.click('[data-row-more="daily"]'); await p.click('.menu [data-delete="daily"]'); await p.click("[data-delete-confirm]"); await p.waitForTimeout(150);
    ok(!(await p.$('[data-task="daily"]')), "confirm Delete removes the task", w);
    ok(!(await p.$(".swipe-actions, .swipe-wrap")), "no swipe actions on rows", w);

    // row -> detail
    await p.click('[data-task="setup-guide"] .task-row'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "detail", "tapping a row opens detail", w);
    const stages = await p.$$eval(".bar-step span", (els) => els.map((e) => e.textContent));
    ok(stages.join(",") === "Align,Execute,Review,Ship,Retro", "detail shows 5 stages", w);
    const secs = await p.$$eval(".section-title span", (els) => els.map((e) => e.textContent));
    ok(secs.join(",") === "Intention,End state,Steps,Research", "detail sections order (no result yet): " + secs.join(","), w);
    await p.click("[data-detail-more]");
    ok(await p.isVisible(".menu [data-delete]"), "detail ⋯ opens menu", w);
    await p.keyboard.press("Escape");
    await p.click('a.check-row[href*="evidence"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "evidence", "End state check opens Evidence", w);
    await p.click("[data-shot]");
    ok(await p.isVisible("[data-shot-view] img"), "screenshot opens inline", w);
    await p.click('a.list-row[href*="session"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "session", "Evidence links to Session", w);
    await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "detail", "Session back returns to detail", w);
    await p.click('a.check-row[href*="session"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "session", "Steps row opens Session", w);
    await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "tasks", "detail back returns to Tasks", w);

    // verify flow
    await p.click('[data-task="pricing"] .task-row'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    const secs2 = await p.$$eval(".section-title span", (els) => els.map((e) => e.textContent));
    ok(secs2.join(",") === "Intention,End state,Steps,Result", "detail with result: " + secs2.join(","), w);
    ok(await p.isVisible("[data-verify]"), "human check task shows bottom Verify", w);
    await p.click("[data-verify]"); await p.waitForTimeout(150);
    ok(!(await p.$("[data-verify]")) && (await p.$$eval(".bar-step.is-done", (e) => e.length)) === 5, "Verify marks the check passed and task done", w);
    // detail delete returns to tasks
    await p.click("[data-detail-more]"); await p.click(".menu [data-delete]"); await p.click("[data-delete-confirm]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await screen()) === "tasks" && !(await p.$('[data-task="pricing"]')), "detail Delete removes task and returns to Tasks", w);

    // chat cards
    await p.click('.nav-item[aria-label="Chat"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await p.$$eval("#plan-approval .question-option", (e) => e.length)) === 3, "plan card has 3 numbered options", w);
    const q1 = await p.getAttribute("[data-action-card]", "data-action-card");
    await p.click("[data-action-card] [data-reply]");
    ok(await p.isVisible(".reply-context"), "Reply shows reply context above composer", w);
    await p.fill("#msg", "Only on weekdays"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    ok((await p.$$eval(".bubble .quote", (e) => e.length)) === 1, "free reply is sent quoting the card", w);
    await p.click("[data-action-card] [data-skip]"); await p.waitForTimeout(150);
    const q2 = await p.getAttribute("[data-action-card]", "data-action-card");
    ok(q2 && q2 !== q1 && !(await p.$(".queue-more")), "Skip removes the card and shows the next one", w);
    await p.click('[data-action-card] [data-option="1"]'); await p.waitForTimeout(150);
    ok(!(await p.$("[data-action-card]")), "picking an option removes the card", w);
    await p.reload(); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok(!(await p.$("[data-action-card]")), "skipped/answered cards stay gone after reload", w);
    await p.click('#plan-approval [data-option="0"]'); await p.waitForTimeout(150);
    ok(!(await p.$("#plan-approval")), "approving the plan removes the plan card", w);

    // settings: theme, tiers, subpages
    await p.click('[aria-label="Settings"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    await p.click('[data-theme-choice="dark"]'); await p.waitForTimeout(100);
    ok((await p.evaluate(() => document.documentElement.dataset.theme)) === "dark", "theme toggle sets dark", w);
    await p.click('.nav-item[aria-label="Tasks"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    ok((await p.evaluate(() => document.documentElement.dataset.theme)) === "dark", "theme persists across screens", w);
    await p.click('.nav-item[aria-label="Chat"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    await p.click('[aria-label="Settings"]'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    await p.click('[data-theme-choice="light"]');
    ok((await p.evaluate(() => document.documentElement.dataset.theme)) === "light", "theme toggle sets light", w);
    await p.click('[data-tier="frontier"]');
    ok(await p.isVisible("[data-tier-sheet]"), "tier row opens model picker", w);
    await p.click('[data-pick="xai/grok-4.7"]'); await p.waitForTimeout(150);
    ok((await p.textContent('[data-tier="frontier"] .trail')).includes("xai/grok-4.7"), "picked model is saved for the tier", w);
    for (const [label, scr] of [["Memory", "memory"], ["Usage", "usage"], ["Password", "password"], ["AI Gateway key", "key"]]) {
      await p.click('.list-row:has-text("' + label + '")'); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
      ok((await screen()) === scr, "Settings opens " + label, w);
      if (scr === "usage") ok((await p.$$eval("[data-by-model] tbody tr", (e) => e.length)) === 4 && (await p.$$(".tier-counts .stat")).length === 4, "Usage shows by-model table and 4 auto tier counts", w);
      await p.click("[data-back]"); await p.waitForLoadState('load'); await p.waitForSelector('.app-shell'); await p.waitForTimeout(150);
    }
    // sidebar never present
    ok(!(await p.$('[class*="sidebar"], .panes, .pane-detail')), "no sidebar", w);
    ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""), w);
    await ctx.close();
  }
  await browser.close();
  out.push("\nTOTAL: " + pass + " passed, " + fail + " failed on " + base);
  console.log(out.join("\n"));
  require("fs").writeFileSync(require("path").join(__dirname, "verify-flows-output.txt"), out.join("\n") + "\n");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
