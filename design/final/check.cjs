#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Design-system self-check for the BusyBoy final mockups.
// Serves this folder over http and loads every screen at 390x844, 768x1024, 1280x800 in light and dark.
const { chromium } = require("/workspace/smoke/node_modules/playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");

const screens = ["chat", "tasks", "detail", "evidence", "session", "settings"];
const vps = [[390, 844], [768, 1024], [1280, 800]];
const themes = ["light", "dark"];
const mime = { ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

const iconFiles = Object.fromEntries(fs.readdirSync(path.join(__dirname, "icons"))
  .filter((f) => f.endsWith(".svg"))
  .map((f) => ["icons/" + f, fs.readFileSync(path.join(__dirname, "icons", f), "utf8")]));

const server = http.createServer((req, res) => {
  const f = path.join(__dirname, decodeURIComponent(req.url.split("?")[0]).replace(/^\//, "") || "index.html");
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": mime[path.extname(f)] || "application/octet-stream" });
    res.end(d);
  });
});

function audit(iconFiles) {
  const iconAssets = new Map(Object.entries(iconFiles).map(([name, text]) => {
    const holder = document.createElement("div");
    holder.innerHTML = text;
    return [name, holder.firstElementChild];
  }));
  const SPACE = [0, 4, 8, 12, 16, 24, 32];
  const SIZES = [28, 20, 16, 13];
  const WEIGHTS = ["400", "600"];
  const RADII = [0, 4, 16];
  const ICONS = [16, 20, 24];
  const violations = [];
  const px = (v) => (v === "normal" || v === "auto" ? 0 : parseFloat(v));
  const near = (a, b) => Math.abs(a - b) < 0.6;
  const inSet = (v, set) => set.some((s) => near(v, s));
  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    if (el.classList.length) s += "." + [...el.classList].slice(0, 3).join(".");
    const t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return t ? `${s} "${t}"` : s;
  };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // Token colors resolved in the current theme.
  const probe = document.createElement("span");
  document.body.appendChild(probe);
  const tokenNames = [...document.styleSheets]
    .flatMap((ss) => { try { return [...ss.cssRules]; } catch { return []; } })
    .filter((r) => r.selectorText === ":root")
    .flatMap((r) => [...r.style].filter((p) => p.startsWith("--ui-")));
  const colors = new Set(["rgba(0, 0, 0, 0)", "transparent"]);
  for (const n of new Set(tokenNames)) {
    probe.style.color = `var(${n})`;
    const c = getComputedStyle(probe).color;
    if (c) colors.add(c);
  }
  probe.remove();

  const spacingProps = [
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "marginTop", "marginRight", "marginBottom", "marginLeft",
    "rowGap", "columnGap",
  ];
  const radiusProps = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"];

  for (const el of document.querySelectorAll("body *")) {
    if (el.closest("script, style") || el.tagName === "SCRIPT") continue;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const isForm = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

    for (const p of spacingProps) {
      const raw = cs[p];
      if (raw === "normal") continue;
      const v = px(raw);
      if (!inSet(v, SPACE)) violations.push(`spacing ${p}=${raw} on ${desc(el)}`);
    }
    const fs_ = px(cs.fontSize);
    if (!inSet(fs_, SIZES)) violations.push(`font-size ${cs.fontSize} on ${desc(el)}`);
    if (!WEIGHTS.includes(cs.fontWeight)) violations.push(`font-weight ${cs.fontWeight} on ${desc(el)}`);
    if (!cs.fontFamily.includes("Inter")) violations.push(`font-family ${cs.fontFamily} on ${desc(el)}`);

    for (const p of radiusProps) {
      const raw = cs[p];
      if (raw.includes("%")) { violations.push(`radius ${p}=${raw} on ${desc(el)}`); continue; }
      if (!inSet(px(raw), RADII)) violations.push(`radius ${p}=${raw} on ${desc(el)}`);
    }

    // Borders: only inputs and focus rings may draw one.
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const w = px(cs[`border${side}Width`]);
      const st = cs[`border${side}Style`];
      const col = cs[`border${side}Color`];
      if (w > 0 && st !== "none" && col !== "rgba(0, 0, 0, 0)" && !isForm) {
        violations.push(`border ${side.toLowerCase()} ${w}px on ${desc(el)}`);
      }
    }
    if (cs.boxShadow !== "none") violations.push(`box-shadow on ${desc(el)}`);

    for (const p of ["color", "backgroundColor"]) {
      const c = cs[p];
      if (p === "backgroundColor" && c === "rgba(0, 0, 0, 0)") continue;
      if (!colors.has(c)) violations.push(`color ${p}=${c} not a token on ${desc(el)}`);
    }

    if (el.classList.contains("icon")) {
      const source = el.getAttribute("data-icon") || "";
      const asset = iconAssets.get(source);
      const iw = parseFloat(cs.width), ih = parseFloat(cs.height);
      if (!inSet(iw, ICONS) || !inSet(ih, ICONS)) violations.push("icon size " + iw + "x" + ih + "px on " + desc(el));
      const compact = (v) => v.split(/\s+/).join(" ").replace(/\s*(<|>)\s*/g, "$1").trim();
      const validSource = source.startsWith("icons/") && source.endsWith(".svg") && !source.slice(6).includes("/");
      if (el.tagName.toLowerCase() !== "svg" || !validSource || !asset ||
          el.getAttribute("viewBox") !== "0 0 24 24" || asset.getAttribute("viewBox") !== "0 0 24 24" ||
          compact(el.innerHTML) !== compact(asset.innerHTML)) {
        violations.push("icon does not come from design/final/icons: " + (source || "missing source") + " on " + desc(el));
      }
    }
  }

  // Tap targets.
  for (const el of document.querySelectorAll('a, button, input, textarea, [role="button"], [role="switch"], [role="menuitem"]')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 43.5 || r.width < 43.5) violations.push(`tap target ${Math.round(r.width)}x${Math.round(r.height)} on ${desc(el)}`);
  }

  // One primary button per screen (visible only).
  const primaries = [...document.querySelectorAll(".btn-primary")].filter(visible);
  if (primaries.length > 1) violations.push(`${primaries.length} primary buttons visible`);

  // Shared layout: AppShell, PageHeader, nav.
  if (!document.querySelector(".app-shell")) violations.push("missing .app-shell");
  const headers = [...document.querySelectorAll(".page-header")];
  if (!headers.length) violations.push("missing .page-header");
  const headerInfo = headers.filter((h) => visible(h)).map((h) => {
    const bar = h.querySelector(".page-header-bar");
    const cs = getComputedStyle(bar);
    const col = getComputedStyle(bar);
    return {
      barHeight: Math.round(bar.getBoundingClientRect().height),
      pad: [cs.paddingTop, cs.paddingBottom].join(" "),
      colPad: [col.paddingLeft, col.paddingRight].join(" "),
      hidden: !visible(h),
    };
  });
  // Content column gutters identical for every .column on the screen.
  const gutters = new Set([...document.querySelectorAll(".column")].filter(visible).map((c) => getComputedStyle(c).paddingLeft));
  if (gutters.size > 1) violations.push(`column gutters differ: ${[...gutters].join(", ")}`);

  // Header slots and centered content.
  for (const bar of document.querySelectorAll(".page-header-bar")) {
    if (!visible(bar)) continue;
    const r = bar.getBoundingClientRect();
    const c = getComputedStyle(bar);
    const slots = [...bar.children];
    if (slots.length !== 3) { violations.push("PageHeader must have left, center and right slots"); continue; }
    if (slots[1].querySelector(".icon")) violations.push("icon in centered header slot");
    const actions = [...slots[2].querySelectorAll(".page-header-action")];
    if (actions.length > 1) violations.push("more than one right header action");
    for (const action of actions) {
      if (Math.abs(action.getBoundingClientRect().right - (r.right - parseFloat(c.paddingRight))) > 1)
        violations.push("header action is not at the right edge on " + desc(action));
    }
    const back = slots[0].querySelector(".page-header-back");
    if (back && Math.abs(back.getBoundingClientRect().left - (r.left + parseFloat(c.paddingLeft))) > 1)
      violations.push("back action is not at the left edge");
    const screen = document.querySelector(".app-shell").dataset.screen;
    if ((screen === "chat" || screen === "tasks") && !bar.closest(".pane-detail")) {
      if (!slots[2].querySelector("[aria-label=Settings]")) violations.push("top-level header is missing right-side Settings");
    }
  }
  for (const col of document.querySelectorAll(".page-header > .column, .page-body > .column, .page-footer > .column, .sticky-action > .column")) {
    if (!visible(col)) continue;
    const parent = col.parentElement.getBoundingClientRect();
    const r = col.getBoundingClientRect();
    if (Math.abs((r.left + r.right) / 2 - (parent.left + col.parentElement.clientWidth / 2)) > 1)
      violations.push("content column is not centered: " + desc(col));
  }
  const composer = document.querySelector(".composer");
  if (composer) {
    const c = composer.getBoundingClientRect();
    const send = composer.querySelector(".send").getBoundingClientRect();
    if (send.left < c.left || send.right > c.right || send.top < c.top || send.bottom > c.bottom)
      violations.push("send button overflows composer");
  }

  // Page-specific inline styles are not allowed.
  for (const el of document.querySelectorAll("[style]")) violations.push(`inline style on ${desc(el)}`);

  return { violations, headerInfo, gutter: [...gutters][0] };
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch();
  let total = 0;
  const headerSigs = new Map();
  for (const [w, h] of vps) {
    for (const theme of themes) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      for (const s of screens) {
        await page.goto(`http://localhost:${port}/${s}.html?theme=${theme}`);
        await page.waitForTimeout(100);
        const { violations, headerInfo, gutter } = await page.evaluate(audit, iconFiles);
        for (const hi of headerInfo) {
          const key = `${w}`;
          const sig = `bar=${hi.barHeight} pad=${hi.pad} gutter=${gutter}`;
          if (!headerSigs.has(key)) headerSigs.set(key, new Map());
          const m = headerSigs.get(key);
          if (!m.has(sig)) m.set(sig, []);
          m.get(sig).push(`${s}/${theme}`);
        }
        total += violations.length;
        console.log(`${violations.length === 0 ? "PASS" : "FAIL"} ${s} ${w}x${h} ${theme}: ${violations.length} violation(s)`);
        for (const v of [...new Set(violations)]) console.log("   - " + v);
      }
      await page.close();
    }
  }
  console.log("\nPageHeader consistency (bar height, bar padding, column gutter) per breakpoint:");
  for (const [w, m] of headerSigs) {
    if (m.size === 1) {
      const [sig, list] = [...m.entries()][0];
      console.log(`  PASS ${w}px: identical across ${list.length} headers — ${sig}`);
    } else {
      total += m.size;
      console.log(`  FAIL ${w}px: ${m.size} different header signatures`);
      for (const [sig, list] of m) console.log(`    ${sig} <- ${[...new Set(list)].join(", ")}`);
    }
  }
  await browser.close();
  server.close();
  console.log(`\nTOTAL violations: ${total}`);
  process.exit(total ? 1 : 0);
})();
