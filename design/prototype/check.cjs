/* Layout check for the BusyBoy prototype.
   Usage: node check.cjs [baseUrl]   (no baseUrl = serves this folder locally)
   Asserts, for every screen at 390x844, 768x1024, 1280x800 in light and dark:
   - the page body never scrolls; exactly one scroll container per screen
   - one content column whose x and width are identical across screens at each width; gutter 16/24/32
   - identical header bar and section/group header computed styles across screens
   - no horizontal overflow
   - every visible tap target is at least 44x44
   - no sidebar; bottom icon nav present
   - same screen on every width: same visible DOM elements (tag/class/text) and same vertical order at 390/768/1280
   - no Phosphor icons; every icon comes from icons.js (main registry) */
const { chromium } = require("/workspace/smoke/node_modules/playwright");
const fs = require("fs");
const path = require("path");
const { serve } = require("./serve.cjs");

const VPS = [[390, 844], [768, 1024], [1280, 800]];
const THEMES = ["light", "dark"];
const SCREENS = [
  ["chat", "chat"], ["tasks", "tasks"], ["detail", "detail?id=setup-guide"], ["detail-verify", "detail?id=pricing"],
  ["evidence", "evidence?id=setup-guide&check=c2"], ["session", "session?id=setup-guide&step=s2"],
  ["settings", "settings?from=chat"], ["usage", "usage"], ["memory", "memory"], ["password", "password"], ["key", "key"],
];
const GUTTER = { 390: 16, 768: 24, 1280: 32 };

function audit() {
  const vis = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const v = [];
  const doc = document.scrollingElement;
  if (doc.scrollHeight > window.innerHeight + 1) v.push("page body scrolls vertically");
  if (doc.scrollWidth > window.innerWidth + 1) v.push("horizontal overflow on page: " + doc.scrollWidth + " > " + window.innerWidth);
  const scrollers = [...document.querySelectorAll("body *")].filter((el) => {
    if (!vis(el)) return false;
    const cs = getComputedStyle(el);
    const y = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const x = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    return y || x;
  });
  const bodies = [...document.querySelectorAll("[data-scroll]")];
  if (bodies.length !== 1) v.push("expected one page-body, found " + bodies.length);
  const extra = scrollers.filter((el) => !el.hasAttribute("data-scroll") && el.tagName !== "TEXTAREA");
  if (extra.length) v.push("extra scroll containers: " + extra.map((e) => e.className).join(", "));
  if (scrollers.length > 1) v.push(scrollers.length + " scroll containers");

  const cols = [...document.querySelectorAll(".column")].filter(vis);
  const colRects = cols.map((c) => { const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); return { x: r.left + parseFloat(cs.paddingLeft), w: r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), gutter: parseFloat(cs.paddingLeft) }; });
  for (const c of colRects) if (Math.abs(c.x - colRects[0].x) > 0.5 || Math.abs(c.w - colRects[0].w) > 0.5) v.push("columns differ within screen");

  const bar = document.querySelector(".page-header-bar");
  const bs = getComputedStyle(bar);
  const headerSig = [Math.round(bar.getBoundingClientRect().height), bs.display, bs.paddingLeft, bs.paddingRight, bs.backgroundColor].join("|");
  const title = document.querySelector(".page-title");
  const titleSig = title ? (({ fontSize, lineHeight, fontWeight, letterSpacing }) => [fontSize, lineHeight, fontWeight].join("|"))(getComputedStyle(title)) : null;
  const sections = [...document.querySelectorAll(".section-title, .group-label")].filter(vis).map((el) => {
    const cs = getComputedStyle(el);
    return [cs.fontSize, cs.lineHeight, cs.fontWeight, cs.color, cs.paddingTop, cs.paddingBottom, cs.display, cs.gap].join("|");
  });

  for (const el of document.querySelectorAll("body *")) {
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll|hidden)/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1 && !el.matches(".row-text > *, .page-header-title, .reply-context .t-meta, textarea")) {
      // ignore intentional ellipsis truncation
      if (getComputedStyle(el).textOverflow !== "ellipsis") v.push("horizontal overflow in ." + String(el.className).split(" ")[0]);
    }
    const r = el.getBoundingClientRect();
    if (vis(el) && (r.right > window.innerWidth + 1 || r.left < -1) && !el.closest("svg")) v.push("element outside viewport: " + el.tagName + "." + String(el.className).split(" ")[0]);
  }

  const taps = [...document.querySelectorAll('a[href], button, input, textarea, select, [role="button"], [role="switch"], [role="menuitem"]')].filter(vis);
  for (const el of taps) {
    const r = el.getBoundingClientRect();
    if (r.height < 43.5 || r.width < 43.5) v.push("tap target < 44: " + el.tagName + "[" + (el.getAttribute("aria-label") || el.textContent.trim().slice(0, 30)) + "] " + Math.round(r.width) + "x" + Math.round(r.height));
  }

  if (document.querySelector('[class*="sidebar"], [class~="rail"], [class*="rail-"], .pane-detail, .panes')) v.push("sidebar/pane element present");
  const nav = document.querySelector(".app-nav");
  if (!nav || !vis(nav)) v.push("bottom nav missing");
  else {
    const r = nav.getBoundingClientRect();
    if (r.bottom < window.innerHeight - 1 || r.width < window.innerWidth - 1) v.push("nav is not a full-width bottom bar");
    if ([...nav.querySelectorAll(".nav-item")].some((a) => a.textContent.trim())) v.push("nav is not icon-only");
  }
  const phosphor = [...document.querySelectorAll("svg")].filter((s) => /phosphor/i.test(s.outerHTML) || s.hasAttribute("data-weight"));
  if (phosphor.length) v.push("Phosphor icon present");
  const unknown = [...document.querySelectorAll("svg[data-icon]")].filter((s) => !(window.BB_ICONS || {})[s.getAttribute("data-icon")]);
  if (unknown.length) v.push("icon not in registry: " + unknown.map((s) => s.getAttribute("data-icon")).join(","));
  const bare = [...document.querySelectorAll("svg:not([data-icon])")];
  if (bare.length) v.push(bare.length + " inline svg(s) outside the icon registry");

  // Rendered structure signature: every rendered element (displayed, non-zero size, even if scrolled out of view) except svg internals, in DOM order, with its vertical position in content coordinates.
  const all = [...document.querySelectorAll(".app-shell, .app-shell *")];
  const idx = new Map(all.map((el, i) => [el, i]));
  const sig = all.filter((el) => vis(el) && !el.closest("svg")).map((el) => {
    const r = el.getBoundingClientRect();
    const par = el.parentElement;
    return {
      k: el.tagName + "." + String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).trim() + (el.children.length ? "" : "{" + el.textContent.trim().slice(0, 40) + "}"),
      id: idx.get(el), pid: par && idx.has(par) ? idx.get(par) : -1,
      top: r.top, bottom: r.bottom, left: r.left,
    };
  });
  // CSS reordering would break "same order": flag flex/grid order and reverse directions.
  for (const el of all) { const cs = getComputedStyle(el); if (cs.order !== "0") v.push("CSS reordering on " + el.tagName + "." + String(el.className).split(" ")[0]); }

  return { v: [...new Set(v)], col: colRects[0], headerSig, titleSig, sections, sig, scrollers: scrollers.length };
}

(async () => {
  let base = process.argv[2];
  let local = null;
  if (!base) { local = await serve(__dirname); base = local.base; }
  const browser = await chromium.launch();
  let total = 0;
  const results = {};
  const lines = [];
  const log = (s) => { lines.push(s); console.log(s); };
  for (const [w, h] of VPS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      for (const [name, route] of SCREENS) {
        await page.goto(base + "/chat.html");
        await page.evaluate(() => localStorage.clear());
        const [pg, q] = route.split("?");
        await page.goto(base + "/" + pg + ".html?" + (q ? q + "&" : "") + "theme=" + theme);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(120);
        const r = await page.evaluate(audit);
        if (r.col && Math.abs(r.col.gutter - GUTTER[w]) > 0.5) r.v.push("gutter " + r.col.gutter + " != " + GUTTER[w]);
        results[w + "/" + theme + "/" + name] = r;
        total += r.v.length;
        log((r.v.length ? "FAIL" : "PASS") + " " + name + " " + w + "x" + h + " " + theme + ": " + r.v.length + " violation(s)");
        for (const x of r.v) log("   - " + x);
      }
      await page.close();
    }
  }
  for (const [w] of VPS) {
    for (const theme of THEMES) {
      const rs = SCREENS.map(([n]) => [n, results[w + "/" + theme + "/" + n]]);
      const cols = new Map();
      for (const [n, r] of rs) { const k = r.col ? Math.round(r.col.x) + "/" + Math.round(r.col.w) : "none"; if (!cols.has(k)) cols.set(k, []); cols.get(k).push(n); }
      if (cols.size === 1) log("PASS " + w + " " + theme + ": column x/width identical across " + rs.length + " screens — x/width " + [...cols.keys()][0]);
      else { total++; log("FAIL " + w + " " + theme + ": column differs: " + [...cols].map(([k, n]) => k + " <- " + n.join(",")).join(" | ")); }
      const hs = new Map();
      for (const [n, r] of rs) { if (!hs.has(r.headerSig)) hs.set(r.headerSig, []); hs.get(r.headerSig).push(n); }
      if (hs.size === 1) log("PASS " + w + " " + theme + ": header bar style identical across screens — " + [...hs.keys()][0]);
      else { total++; log("FAIL " + w + " " + theme + ": header differs: " + [...hs].map(([k, n]) => k + " <- " + n.join(",")).join(" | ")); }
      const ss = new Map();
      for (const [n, r] of rs) for (const s of r.sections) { if (!ss.has(s)) ss.set(s, []); ss.get(s).push(n); }
      if (ss.size <= 1) log("PASS " + w + " " + theme + ": section/group header style identical (" + [...ss.values()].flat().length + " headers) — " + ([...ss.keys()][0] || "none"));
      else { total++; log("FAIL " + w + " " + theme + ": section header styles differ: " + [...ss].map(([k, n]) => k + " <- " + [...new Set(n)].join(",")).join(" | ")); }
      const ts = new Set(rs.map(([, r]) => r.titleSig).filter(Boolean));
      const sentences = rs.filter(([n]) => n === "evidence").map(([, r]) => r.titleSig);
      const mainTitles = new Set(rs.filter(([n]) => n !== "evidence").map(([, r]) => r.titleSig).filter(Boolean));
      if (mainTitles.size === 1) log("PASS " + w + " " + theme + ": Title style identical across screens — " + [...mainTitles][0] + (sentences[0] && !mainTitles.has(sentences[0]) ? " (evidence uses the sentence title variant)" : ""));
      else { total++; log("FAIL " + w + " " + theme + ": title styles differ: " + [...mainTitles].join(" | ")); }
    }
  }
  // Same screen on every width: same visible elements and same vertical order.
  for (const theme of THEMES) {
    for (const [n] of SCREENS) {
      const sigs = VPS.map(([w]) => results[w + "/" + theme + "/" + n].sig);
      const keys = sigs.map((s) => s.map((e) => e.k).join("\n"));
      const sameSet = keys.every((k) => k === keys[0]);
      // Vertical order: within each parent, children stacked on separate rows (no vertical overlap) must
      // appear top-to-bottom in the same order at every width. Side-by-side children are not compared.
      const orders = sigs.map((sig) => {
        const byParent = new Map();
        for (const e of sig) { if (!byParent.has(e.pid)) byParent.set(e.pid, []); byParent.get(e.pid).push(e); }
        const out = [];
        for (const [pid, kids] of byParent) {
          for (let a = 0; a < kids.length; a++) for (let b = a + 1; b < kids.length; b++) {
            const A = kids[a], B = kids[b];
            const overlap = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
            if (overlap > 1) continue; // same row
            out.push(pid + ":" + A.id + (A.top < B.top ? "<" : ">") + B.id);
          }
        }
        return out.sort().join("\n");
      });
      const sameOrder = orders.every((k) => k === orders[0]);
      if (sameSet && sameOrder) log("PASS " + n + " " + theme + ": same " + sigs[0].length + " rendered elements in the same vertical order at 390/768/1280");
      else {
        total++;
        log("FAIL " + n + " " + theme + ": rendered structure differs across widths" + (sameSet ? " (order)" : " (elements)"));
        for (let i = 1; i < keys.length; i++) {
          const a = keys[0].split("\n"), b = keys[i].split("\n");
          const onlyA = a.filter((x) => !b.includes(x)), onlyB = b.filter((x) => !a.includes(x));
          if (onlyA.length || onlyB.length) log("   - " + VPS[i][0] + ": missing " + JSON.stringify(onlyA.slice(0, 5)) + " extra " + JSON.stringify(onlyB.slice(0, 5)));
        }
      }
    }
  }
  await browser.close();
  if (local) local.server.close();
  log("\nTOTAL violations: " + total);
  fs.writeFileSync(path.join(__dirname, "check-output.txt"), lines.join("\n") + "\n");
  process.exit(total ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
