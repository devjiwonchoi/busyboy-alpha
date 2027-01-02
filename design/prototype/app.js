/* BusyBoy prototype — vanilla JS, no build step. Renders every screen from one shell. */
(function () {
  "use strict";

  /* ---------------- storage ---------------- */
  var STORE = "busyboy-prototype-v1";
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (e) { return {}; }
  }
  function save(s) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {} }
  var state = load();
  state.removed = state.removed || {};      // taskId -> "deleted"
  state.status = state.status || {};        // taskId -> overridden status
  state.cards = state.cards || {};          // cardId -> "skipped" | "answered"
  state.messages = state.messages || [];    // extra chat messages
  state.tiers = state.tiers || {};          // tier -> model or "Auto"
  state.verified = state.verified || {};    // checkId -> true
  state.filter = state.filter || { status: null, project: null };

  /* ---------------- icons (geometry from main src/components/icons/registry.ts) ---------------- */
  function icon(name, size, cls) {
    var body = (window.BB_ICONS || {})[name] || "";
    var sz = size || 20;
    var c = "icon" + (sz === 16 ? " icon-sm" : sz === 24 ? " icon-lg" : "") + (cls ? " " + cls : "");
    return '<svg class="' + c + '" data-icon="' + name + '" aria-hidden="true" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none">' + body + "</svg>";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  /* ---------------- example data (fake) ---------------- */
  var PROJECTS = [
    { id: "alpha", name: "busyboy-alpha" },
    { id: "site", name: "marketing-site" }
  ];
  var TASKS = [
    { id: "setup-guide", title: "Review local setup guide", project: "alpha", status: "needs_you", stage: 2,
      reason: "GitHub isn’t connected yet.", action: "github",
      intention: "Help new contributors run the project locally.",
      end: [
        { id: "c1", text: "It should run the app locally.", status: "pass" },
        { id: "c2", text: "The setup guide should include a troubleshooting section.", status: "fail" },
        { id: "c3", text: "It should be easy to follow.", status: "human" }
      ],
      steps: [
        { id: "s1", text: "Check existing instructions", status: "done" },
        { id: "s2", text: "Document installation", status: "running" },
        { id: "s3", text: "Document running the app", status: "pending" },
        { id: "s4", text: "Verify setup on a clean machine", status: "pending" },
        { id: "s5", text: "Open a pull request", status: "pending" }
      ],
      research: { summary: "New contributors need exact prerequisites and one command per step. Add a short troubleshooting section for common installation and environment errors.",
        sources: [
          { title: "Next.js installation guide", type: "Web article", url: "https://nextjs.org/docs/app/getting-started/installation" },
          { title: "Contributor onboarding", type: "Notion", url: "https://www.notion.so" },
          { title: "New contributor setup issues", type: "Slack", url: "https://slack.com" }
        ] } },
    { id: "slack", title: "Connect Slack notifications", project: null, status: "needs_you", stage: 0,
      reason: "BusyBoy needs to know where to reach you.",
      intention: "Get notified in Slack when a task needs me.",
      end: [{ id: "c1", text: "It should post to the chosen Slack channel.", status: "pending" }],
      steps: [{ id: "s1", text: "Connect the Slack workspace", status: "pending" }, { id: "s2", text: "Send a test message", status: "pending" }] },
    { id: "pricing", title: "Check the pricing page copy", project: "site", status: "needs_you", stage: 4, verify: "c2",
      reason: "One check needs you to verify it.",
      intention: "Make sure the pricing page says the same thing as the plan sheet.",
      end: [
        { id: "c1", text: "It should list the same three plans.", status: "pass" },
        { id: "c2", text: "It should read clearly to a new customer.", status: "human" }
      ],
      steps: [{ id: "s1", text: "Compare the page with the plan sheet", status: "done" }, { id: "s2", text: "Take screenshots of the pricing page", status: "done" }],
      result: { pr: 212, ci: "Checks passed" } },
    { id: "screenshot", title: "Capture example.com screenshot", project: null, status: "failed", stage: 1, failed: true,
      reason: "The page didn’t load after three tries.",
      intention: "Save a screenshot of example.com for the weekly report.",
      end: [{ id: "c1", text: "It should save a full-page screenshot.", status: "fail" }],
      steps: [{ id: "s1", text: "Open example.com", status: "failed", note: "Tried 3 times · timed out" }, { id: "s2", text: "Save the screenshot", status: "pending" }] },
    { id: "dev-guide", title: "Write local development guide", project: "alpha", status: "in_progress", stage: 1,
      intention: "Explain how to develop on the project day to day.",
      end: [{ id: "c1", text: "It should cover running tests.", status: "pending" }, { id: "c2", text: "It should cover the dev server.", status: "pending" }],
      steps: [{ id: "s1", text: "Read the current scripts", status: "done" }, { id: "s2", text: "Write the guide", status: "running" }, { id: "s3", text: "Open a pull request", status: "pending" }] },
    { id: "readme", title: "Add MVP status to README", project: null, status: "in_progress", stage: 3,
      intention: "Tell visitors the project is an early MVP.",
      end: [{ id: "c1", text: "It should show an MVP note at the top of the README.", status: "pass" }],
      steps: [{ id: "s1", text: "Add the MVP note", status: "done" }, { id: "s2", text: "Open a pull request", status: "done" }],
      result: { pr: 208, ci: "Checks running" } },
    { id: "gh-app", title: "Document GitHub App setup", project: "alpha", status: "queued", stage: 0,
      intention: "Explain how to install the GitHub App.",
      end: [{ id: "c1", text: "It should list every permission the app needs.", status: "pending" }],
      steps: [{ id: "s1", text: "List the app permissions", status: "pending" }] },
    { id: "daily", title: "Send daily task summary", project: null, status: "queued", stage: 0,
      intention: "Send a short summary of today’s tasks every evening.",
      end: [{ id: "c1", text: "It should arrive once a day.", status: "pending" }],
      steps: [{ id: "s1", text: "Draft the summary format", status: "pending" }] },
    { id: "release", title: "Draft release notes", project: null, status: "done", stage: 5,
      intention: "Summarize what changed in this release.",
      end: [{ id: "c1", text: "It should list every merged change.", status: "pass" }],
      steps: [{ id: "s1", text: "Collect merged changes", status: "done" }, { id: "s2", text: "Write the notes", status: "done" }],
      result: { pr: 201, ci: "Merged" } },
    { id: "signin", title: "Fix sign-in redirect", project: "alpha", status: "done", stage: 5,
      intention: "Send people back to the page they came from after sign-in.",
      end: [{ id: "c1", text: "It should return to the original page.", status: "pass" }],
      steps: [{ id: "s1", text: "Find the redirect bug", status: "done" }, { id: "s2", text: "Fix and open a pull request", status: "done" }],
      result: { pr: 197, ci: "Merged" } },
    { id: "old-banner", title: "Remove old beta banner", project: "site", status: "canceled", stage: 1,
      intention: "Remove the beta banner from the home page.",
      end: [{ id: "c1", text: "It should no longer show the beta banner.", status: "pending" }],
      steps: [{ id: "s1", text: "Find the banner", status: "done" }, { id: "s2", text: "Remove it", status: "pending" }] }
  ];
  var GROUPS = [
    { id: "needs_you", label: "Needs you", icon: "attention", cls: "c-needs" },
    { id: "in_progress", label: "In progress", icon: "circle-notch", cls: "c-running spin" },
    { id: "queued", label: "Queued", icon: "circle", cls: "muted" },
    { id: "done", label: "Done", icon: "check-circle", cls: "c-success" },
    { id: "failed", label: "Failed", icon: "x-circle", cls: "c-destructive" },
    { id: "canceled", label: "Canceled", icon: "circle", cls: "muted" }
  ];
  var STAGES = ["Align", "Execute", "Review", "Ship", "Retro"];

  function projectName(id) { var p = PROJECTS.filter(function (x) { return x.id === id; })[0]; return p ? p.name : null; }
  function taskById(id) { return TASKS.filter(function (t) { return t.id === id; })[0] || null; }
  function taskStatus(t) { return state.status[t.id] || t.status; }
  function liveTasks() { return TASKS.filter(function (t) { return state.removed[t.id] !== "deleted"; }); }
  function needsYouCount() { return liveTasks().filter(function (t) { return taskStatus(t) === "needs_you"; }).length; }
  function cancellable(t) { var s = taskStatus(t); return s !== "done" && s !== "canceled"; }

  var params = new URLSearchParams(location.search);
  function url(page, extra) {
    var q = new URLSearchParams();
    if (extra) Object.keys(extra).forEach(function (k) { if (extra[k] != null) q.set(k, extra[k]); });
    var th = params.get("theme");
    if (th === "light" || th === "dark") q.set("theme", th);
    var s = q.toString();
    return page + (s ? "?" + s : "");
  }

  /* ---------------- theme ---------------- */
  function currentTheme() {
    var t = document.documentElement.dataset.theme;
    if (t === "light" || t === "dark") return t;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  (function initTheme() {
    var t = params.get("theme") || state.theme;
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  })();

  /* ---------------- shell ---------------- */
  function header(o) {
    var left = o.back ? '<a class="page-header-back" href="' + esc(o.back.href) + '" data-back>' + icon("caret-left", 24) + "<span>" + esc(o.back.label) + "</span></a>" : "";
    var right = o.gear ? '<a class="page-header-action" href="' + esc(o.gear) + '" aria-label="Settings">' + icon("gear-six", 24) + "</a>"
      : o.more ? '<button class="page-header-action" type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded="false" data-detail-more>' + icon("dots-three", 24) + "</button>" : "";
    var titleRow = o.title != null ? '<div class="page-title-row column"><h1 class="page-title' + (o.sentence ? " page-title-sentence" : "") + '">' + esc(o.title) + "</h1>" + (o.titleAction || "") + "</div>" : "";
    return '<header class="page-header"><div class="page-header-bar column"><div>' + left + '</div><p class="page-header-title">' + esc(o.label || "") + "</p><div>" + right + "</div></div>" + titleRow + "</header>";
  }
  function nav(active) {
    var n = needsYouCount();
    return '<nav class="app-nav" aria-label="Main">' +
      '<a class="nav-item" href="' + url("chat.html") + '" aria-label="Chat"' + (active === "chat" ? ' aria-current="page"' : "") + ">" + icon("chat-filled", 24) + "</a>" +
      '<a class="nav-item" href="' + url("tasks.html") + '" aria-label="Tasks"' + (active === "tasks" ? ' aria-current="page"' : "") + ">" + icon("list-checks", 24) + (n ? '<span class="nav-badge" aria-hidden="true"></span>' : "") + "</a>" +
      "</nav>";
  }
  function shell(screen, head, body, footer, active, cls) {
    return '<div class="app-shell' + (cls ? " " + cls : "") + '" data-screen="' + screen + '"><div class="app-main">' + head +
      '<main class="page-body" data-scroll>' + body + "</main>" + (footer || "") + "</div>" + nav(active) + "</div>";
  }
  function sectionTitle(text, ic) { return '<h2 class="section-title">' + (ic || "") + "<span>" + esc(text) + "</span></h2>"; }

  /* ---------------- status icons ---------------- */
  function statusIcon(kind, size) {
    size = size || 20;
    if (kind === "pass" || kind === "done") return icon("check-circle", size, "c-success");
    if (kind === "fail" || kind === "failed") return icon("x-circle", size, "c-destructive");
    if (kind === "running") return icon("circle-notch", size, "c-running spin");
    if (kind === "human") return icon("human", size, "c-needs");
    return icon("circle", size, "muted");
  }
  function groupIcon(g, size) { return icon(g.icon, size, g.cls); }

  /* ---------------- chat ---------------- */
  var CARDS = [
    { id: "notify", task: "slack", taskTitle: "Connect Slack notifications", prompt: "How should BusyBoy let you know when a task needs you?",
      options: ["Send a push notification", "Send an email", "Don’t notify me"] },
    { id: "troubleshoot", task: "setup-guide", taskTitle: "Review local setup guide", prompt: "The setup guide has no troubleshooting section. What should BusyBoy do?",
      options: ["Add a troubleshooting section", "Leave it as it is", "Show me the guide"] }
  ];
  function openCards() {
    return CARDS.filter(function (c) {
      if (state.cards[c.id]) return false;
      var t = taskById(c.task);
      return t && state.removed[t.id] !== "deleted";
    });
  }
  function question(prompt, options, id, primaryFirst) {
    return '<div class="question" role="group" aria-label="' + esc(prompt) + '"><p class="t-body strong">' + esc(prompt) + '</p><ol class="question-options">' +
      options.map(function (o, i) {
        return '<li><button class="btn question-option ' + (primaryFirst && i === 0 ? "btn-primary" : "btn-secondary") + '" type="button" data-card="' + id + '" data-option="' + i + '"><span>' + (i + 1) + ". " + esc(o) + "</span></button></li>";
      }).join("") +
      '</ol><div class="question-actions"><button class="reply" type="button" data-reply="' + id + '">' + "<span>Reply</span></button>" +
      '<button class="reply reply-skip" type="button" data-skip="' + id + '">Skip</button></div></div>';
  }
  function planCard() {
    if (state.cards.plan) return "";
    var item = function (t) { return '<li class="check-item">' + icon("circle", 20, "muted") + '<span class="t-body">' + esc(t) + "</span></li>"; };
    return '<section class="card" id="plan-approval" aria-label="Plan approval">' +
      '<div class="card-head"><h2 class="t-section grow">Start: Write local setup guide</h2></div>' +
      '<div class="card-block"><h3 class="card-label">Intention</h3><p class="t-body">Help new contributors run the project locally.</p></div>' +
      '<div class="card-block"><h3 class="card-label">End state</h3><ul class="check-list">' + item("It should run the app locally.") + item("It should be easy to follow.") + "</ul></div>" +
      '<div class="card-block"><h3 class="card-label">Steps</h3><ul class="check-list">' + ["Check existing instructions", "Document installation", "Document running the app", "Verify setup on a clean machine", "Open a pull request"].map(item).join("") + "</ul></div>" +
      question("Should I start with this plan?", ["Approve plan", "Edit plan", "Show research"], "plan", true) +
      "</section>";
  }
  function renderChat() {
    var msgs = [
      { role: "user", text: "Write a local setup guide for new contributors." },
      { role: "assistant", text: "Sure. I drafted a plan for the setup guide. Review it and approve to start." }
    ].concat(state.messages);
    var body = '<div class="column chat-scroll">' +
      msgs.slice(0, 2).map(msgHtml).join("") + planCard() + msgs.slice(2).map(msgHtml).join("") + "</div>";
    var cards = openCards();
    var queue = "";
    if (cards.length) {
      var c = cards[0];
      queue = '<div class="card-queue" aria-label="Needs you">' +
        '<section class="action-card" data-action-card="' + c.id + '"><a class="card-task" href="' + url("detail.html", { id: c.task }) + '">' + icon("attention", 16, "c-needs") + '<span class="t-meta muted grow">' + esc(c.taskTitle) + "</span></a>" +
        question(c.prompt, c.options, c.id, false) + "</section>" +
        (cards.length > 1 ? '<p class="t-meta muted queue-more">' + (cards.length - 1) + " more waiting</p>" : "") +
        "</div>";
    }
    var reply = state.replyTo ? '<div class="reply-context">' + icon("chevron", 16, "muted") + '<span class="t-meta muted grow">Replying to: ' + esc(state.replyTo) + '</span><button class="icon-btn" type="button" aria-label="Cancel reply" data-cancel-reply>' + icon("x", 20) + "</button></div>" : "";
    var footer = '<div class="page-footer"><div class="column chat-footer">' + queue + reply +
      '<form class="composer" data-composer><button class="icon-btn" type="button" aria-label="Add attachment" data-attach>' + icon("plus", 20) + '</button>' +
      '<textarea id="msg" rows="1" placeholder="Message BusyBoy…" aria-label="Message BusyBoy"></textarea>' +
      '<button class="send" type="submit" aria-label="Send">' + icon("arrow-up", 20) + "</button></form></div></div>";
    return shell("chat", header({ label: "BusyBoy", gear: url("settings.html", { from: "chat" }) }), body, footer, "chat");
  }
  function msgHtml(m) {
    return '<div class="msg msg-' + m.role + '"><div class="bubble bubble-' + m.role + '">' + (m.quote ? '<span class="quote">' + esc(m.quote) + "</span>" : "") + esc(m.text) + "</div></div>";
  }

  /* ---------------- tasks ---------------- */
  function renderTasks() {
    var f = state.filter;
    var filterActive = !!(f.status || f.project);
    var titleAction = '<button class="icon-btn' + (filterActive ? " is-active" : "") + '" type="button" aria-label="Filter tasks" aria-haspopup="dialog" aria-pressed="' + filterActive + '" data-filter>' + icon("filter", 20) + "</button>";
    var groups = GROUPS.filter(function (g) { return !f.status || f.status === g.id; }).map(function (g) {
      var rows = liveTasks().filter(function (t) { return taskStatus(t) === g.id && (!f.project || t.project === f.project); });
      if (!rows.length) return "";
      return '<section class="task-group" data-group="' + g.id + '"><h2 class="group-label">' + groupIcon(g, 16) + "<span>" + esc(g.label) + "</span></h2>" +
        rows.map(function (t) {
          var pn = projectName(t.project);
          return '<div class="task-item" data-task="' + t.id + '"><a class="task-row" href="' + url("detail.html", { id: t.id }) + '">' + groupIcon(g, 20) +
            '<span class="grow row-text"><span class="t-body">' + esc(t.title) + "</span>" + (pn ? '<span class="t-meta muted">' + esc(pn) + "</span>" : "") + "</span></a>" +
            '<button class="icon-btn" type="button" aria-label="More actions for ' + esc(t.title) + '" aria-haspopup="menu" aria-expanded="false" data-row-more="' + t.id + '">' + icon("dots-three", 20) + "</button></div>";
        }).join("") + "</section>";
    }).join("");
    if (!groups) groups = '<p class="t-body muted empty">No tasks match this filter.</p>';
    var summary = filterActive ? '<p class="t-meta muted" data-filter-summary>Filtered by ' + esc([f.status ? GROUPS.filter(function (g) { return g.id === f.status; })[0].label : null, f.project ? projectName(f.project) : null].filter(Boolean).join(" · ")) + "</p>" : "";
    var body = '<div class="column page-pad"><div class="sections stack-4">' + summary + groups + "</div></div>";
    return shell("tasks", header({ title: "Tasks", gear: url("settings.html", { from: "tasks" }), titleAction: titleAction }), body, "", "tasks");
  }

  /* ---------------- detail ---------------- */
  function stageBar(t) {
    var s = taskStatus(t);
    return '<ol class="stage-bar" aria-label="Progress">' + STAGES.map(function (label, i) {
      var cls = "", ic;
      if (s === "done" || i < t.stage) { cls = "is-done"; ic = icon("check-circle", 24, "c-success"); }
      else if (i === t.stage) {
        if (s === "failed" || t.failed) { cls = "is-failed"; ic = icon("x-circle", 24, "c-destructive"); }
        else if (s === "canceled" || s === "queued" || s === "needs_you" && t.stage === 0) { cls = "is-current"; ic = icon("circle", 24, "muted"); }
        else if (s === "needs_you" && t.action === "github") { cls = "is-current"; ic = icon("circle-notch", 24, "c-running spin"); }
        else if (s === "needs_you") { cls = "is-current"; ic = icon("human", 24, "c-needs"); }
        else { cls = "is-current"; ic = icon("circle-notch", 24, "c-running spin"); }
      } else { ic = icon("stage-upcoming", 24, "stage-upcoming"); }
      return '<li class="bar-step ' + cls + '"' + (cls.indexOf("is-current") >= 0 || cls === "is-failed" ? ' aria-current="step"' : "") + ">" + ic + "<span>" + label + "</span></li>";
    }).join("") + "</ol>";
  }
  function renderDetail() {
    var t = taskById(params.get("id")) || TASKS[0];
    if (state.removed[t.id] === "deleted") {
      return shell("detail", header({ back: { href: url("tasks.html"), label: "Tasks" }, title: "Task not found" }), '<div class="column page-pad"><p class="t-body muted">This task was deleted.</p></div>', "", "tasks");
    }
    var s = taskStatus(t);
    var g = GROUPS.filter(function (x) { return x.id === s; })[0];
    var reason = s === "canceled" && t.status !== "canceled" ? "You canceled this task." : t.reason;
    var humanPending = t.verify && !state.verified[t.verify] && s === "needs_you";
    var end = t.end.map(function (c) {
      var st = c.status;
      if (state.verified[c.id]) st = "pass";
      var href = url("evidence.html", { id: t.id, check: c.id });
      var inner = statusIcon(st, 20) + '<span class="t-body grow">' + esc(c.text) + "</span>";
      if (st === "pending" && c.status !== "human" || c.status === "human" && st !== "pass") return '<li><div class="check-row is-static">' + inner + "</div></li>";
      return '<li><a class="check-row" href="' + href + '">' + inner + '<span class="trail">' + icon("caret-right", 16) + "</span></a></li>";
    }).join("");
    var steps = t.steps.map(function (st) {
      var inner = statusIcon(st.status, 20) + '<span class="grow"><span class="t-body' + (st.status === "done" ? " muted" : "") + (st.status === "running" ? " strong" : "") + '">' + esc(st.text) + "</span>" + (st.note ? '<span class="t-meta muted step-note">' + esc(st.note) + "</span>" : "") + "</span>";
      if (st.status === "pending") return '<li><div class="check-row is-static">' + inner + "</div></li>";
      return '<li><a class="check-row" href="' + url("session.html", { id: t.id, step: st.id }) + '">' + inner + '<span class="trail">' + icon("caret-right", 16) + "</span></a></li>";
    }).join("");
    var result = t.result ? '<section class="section">' + sectionTitle("Result") + '<a class="check-row" href="https://github.com/example/busyboy-alpha/pull/' + t.result.pr + '" target="_blank" rel="noreferrer"><span class="link-accent">PR #' + t.result.pr + '</span><span class="t-body muted grow">' + esc(t.result.ci) + '</span><span class="trail">' + icon("arrow-square-out", 16) + "</span></a></section>" : "";
    var research = t.research ? '<section class="section">' + sectionTitle("Research") + '<p class="t-body">' + esc(t.research.summary) + '</p><div class="stack stack-1">' +
      t.research.sources.map(function (src) {
        return '<a class="check-row" href="' + esc(src.url) + '" target="_blank" rel="noreferrer">' + icon("globe", 20, "muted") + '<span class="t-body grow">' + esc(src.title) + '</span><span class="t-meta muted">' + esc(src.type) + '</span><span class="trail">' + icon("caret-right", 16) + "</span></a>";
      }).join("") + "</div></section>" : "";
    var body = '<div class="column page-pad">' +
      (reason ? '<div class="status-reason">' + groupIcon(g, 20) + '<p class="t-body grow">' + esc(reason) + "</p></div>" : "") +
      stageBar(t) +
      '<div class="sections">' +
      '<section class="section">' + sectionTitle("Intention") + '<p class="t-body">' + esc(t.intention) + "</p></section>" +
      '<section class="section">' + sectionTitle("End state") + '<ul class="stack stack-1">' + end + "</ul></section>" +
      '<section class="section">' + sectionTitle("Steps") + '<ol class="stack stack-1">' + steps + "</ol></section>" +
      result + research +
      "</div></div>";
    var sticky = "";
    if (humanPending) sticky = '<div class="sticky-action"><div class="column"><button class="btn btn-primary btn-block" type="button" data-verify="' + t.verify + '">Verify</button></div></div>';
    else if (t.action === "github" && s === "needs_you") sticky = '<div class="sticky-action"><div class="column"><button class="btn btn-primary btn-block" type="button" data-connect-github>Connect GitHub</button></div></div>';
    var more = s === "done" || s === "canceled" ? true : true;
    return shell("detail", header({ back: { href: url("tasks.html"), label: "Tasks" }, title: t.title, more: more }), body, sticky, "tasks");
  }

  /* ---------------- evidence / session ---------------- */
  function renderEvidence() {
    var t = taskById(params.get("id")) || TASKS[0];
    var c = t.end.filter(function (x) { return x.id === params.get("check"); })[0] || t.end[0];
    var st = state.verified[c.id] ? "pass" : c.status;
    var word = st === "pass" ? "Passed" : st === "fail" ? "Failed" : st === "human" ? "Needs you" : "Not checked yet";
    var cls = st === "pass" ? "c-success" : st === "fail" ? "c-destructive" : st === "human" ? "c-needs" : "muted";
    var note = c.id === "c2" && t.id === "setup-guide" ? "The setup guide has no troubleshooting section." : st === "pass" ? "The check passed." : "";
    var human = c.status === "human" && st !== "pass";
    var running = t.steps.filter(function (x) { return x.status !== "pending"; });
    var sess = running.length ? running[running.length - 1] : null;
    var body = '<div class="column"><div class="subpage-status">' + statusIcon(st === "human" ? "human" : st, 20) + '<span class="t-body strong ' + cls + '">' + word + "</span>" + (st !== "pending" && st !== "human" ? '<span class="t-body muted">· 01:31</span>' : "") + (note ? '<span class="t-body grow">' + esc(note) + "</span>" : "") + "</div>" +
      '<div class="sections">' +
      '<section class="section">' + sectionTitle("How it was checked") + '<div class="stack stack-1"><div class="list-row is-static">' + icon("file-text", 20, "muted") + '<span class="t-body grow">Read the setup guide pull request</span></div><div class="list-row is-static">' + icon("terminal-window", 20, "muted") + '<span class="t-body grow">Followed the install steps on a clean clone</span></div></div></section>' +
      '<section class="section">' + sectionTitle("Evidence") + '<div class="stack stack-1"><button class="list-row" type="button" data-shot>' + icon("image", 20, "muted") + '<span class="t-body grow">Screenshot: setup-guide.png</span><span class="trail">' + icon("caret-right", 16) + '</span></button><div data-shot-view hidden><img class="shot" alt="Screenshot of the setup guide" src="' + shotSvg() + '"></div>' +
      '<button class="list-row" type="button" data-log aria-expanded="false">' + icon("file-text", 20, "muted") + '<span class="t-body grow">Check log</span><span class="trail">' + icon("caret-down", 16) + '</span></button><pre class="log" data-log-view hidden>$ pnpm build\n✓ Compiled successfully\n$ node scripts/check-guide.mjs\n✗ Missing section: Troubleshooting</pre></div></section>' +
      (sess ? '<section class="section">' + sectionTitle("Session") + '<div class="stack stack-1"><a class="list-row" href="' + url("session.html", { id: t.id, step: sess.id }) + '">' + icon("terminal-window", 20, "muted") + '<span class="t-body grow">' + esc(sess.text) + '</span><span class="trail">' + icon("caret-right", 16) + "</span></a></div></section>" : "") +
      "</div></div>";
    var sticky = human ? '<div class="sticky-action"><div class="column"><button class="btn btn-primary btn-block" type="button" data-verify="' + c.id + '" data-verify-back="' + t.id + '">Verify</button></div></div>' : "";
    return shell("evidence", header({ back: { href: url("detail.html", { id: t.id }), label: "Task" }, title: c.text, sentence: true }), body, sticky, "tasks", "subpage");
  }
  function shotSvg() {
    // Inline placeholder screenshot (fake), drawn with neutral grays.
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f4f4f5"/><rect x="0" y="0" width="640" height="36" fill="#e4e4e7"/><circle cx="20" cy="18" r="6" fill="#a1a1aa"/><circle cx="40" cy="18" r="6" fill="#a1a1aa"/><circle cx="60" cy="18" r="6" fill="#a1a1aa"/><rect x="48" y="72" width="280" height="22" rx="4" fill="#3f3f46"/><rect x="48" y="118" width="520" height="12" rx="4" fill="#a1a1aa"/><rect x="48" y="142" width="480" height="12" rx="4" fill="#a1a1aa"/><rect x="48" y="190" width="200" height="16" rx="4" fill="#52525b"/><rect x="48" y="222" width="540" height="12" rx="4" fill="#a1a1aa"/><rect x="48" y="246" width="500" height="12" rx="4" fill="#a1a1aa"/><rect x="48" y="270" width="520" height="12" rx="4" fill="#a1a1aa"/></svg>';
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }
  function renderSession() {
    var t = taskById(params.get("id")) || TASKS[0];
    var st = t.steps.filter(function (x) { return x.id === params.get("step"); })[0] || t.steps[0];
    var running = st.status === "running";
    var failed = st.status === "failed";
    var word = running ? "Running" : failed ? "Failed" : "Done";
    var cls = running ? "c-running" : failed ? "c-destructive" : "c-success";
    var body = '<div class="column"><div class="subpage-status">' + statusIcon(running ? "running" : failed ? "failed" : "done", 20) + '<span class="t-body strong ' + cls + '">' + word + '</span><span class="t-body muted">· Started 01:28 · Cloud · BusyBoy</span></div>' +
      '<div class="sections">' +
      '<section class="section">' + sectionTitle("Summary") + '<div class="stack stack-1"><div class="list-row is-static">' + icon("file-text", 20, "muted") + '<span class="t-body grow">' + (failed ? "Could not open the page after three tries." : running ? "Writing the installation steps from a clean clone." : "Finished: " + esc(st.text).toLowerCase() + ".") + "</span></div></div></section>" +
      '<section class="section">' + sectionTitle("Activity") + '<div class="stack stack-1">' +
        '<div class="list-row is-static">' + icon("terminal-window", 20, "muted") + '<span class="t-body grow">git clone example/busyboy-alpha</span></div>' +
        '<div class="list-row is-static">' + icon("terminal-window", 20, "muted") + '<span class="t-body grow">pnpm install</span></div>' +
        '<div class="list-row is-static">' + icon("file-edit", 20, "muted") + '<span class="t-body grow">Edited README.md</span></div>' +
        '<div class="list-row is-static">' + icon("git-commit", 20, "muted") + '<span class="t-body grow">a81f3d2 · Clarify local setup</span></div>' +
      "</div></section>" +
      '<section class="section">' + sectionTitle("Artifacts") + '<div class="stack stack-1">' +
        '<button class="list-row" type="button" data-shot>' + icon("image", 20, "muted") + '<span class="t-body grow">install-log.png</span><span class="trail">' + icon("caret-right", 16) + "</span></button>" +
        '<div data-shot-view hidden><img class="shot" alt="Screenshot of the install log" src="' + shotSvg() + '"></div>' +
        '<div class="list-row is-static">' + icon("file-text", 20, "muted") + '<span class="t-body grow">setup-report.md</span></div>' +
      "</div></section>" +
      "</div></div>";
    return shell("session", header({ back: { href: url("detail.html", { id: t.id }), label: "Task" }, title: st.text }), body, "", "tasks", "subpage");
  }

  /* ---------------- settings ---------------- */
  var MODELS = ["vercel/auto", "openai/gpt-5.2", "anthropic/claude-sonnet-4.5", "google/gemini-3-pro", "xai/grok-4.7"];
  var TIERS = [
    { id: "light", label: "Light", hint: "Short answers and quick edits" },
    { id: "standard", label: "Standard", hint: "Everyday tasks" },
    { id: "advanced", label: "Advanced", hint: "Multi-step work" },
    { id: "frontier", label: "Frontier", hint: "The hardest problems" }
  ];
  function settingsBack() {
    var from = params.get("from");
    if (from === "tasks") return { href: url("tasks.html"), label: "Tasks" };
    return { href: url("chat.html"), label: "Chat" };
  }
  function renderSettings() {
    var theme = state.theme || "system";
    var seg = '<div class="segmented" role="group" aria-label="Appearance">' + ["system", "light", "dark"].map(function (v) {
      return '<button type="button" data-theme-choice="' + v + '" aria-pressed="' + (theme === v) + '">' + v.charAt(0).toUpperCase() + v.slice(1) + "</button>";
    }).join("") + "</div>";
    var link = function (href, ic, label, trail) {
      return '<a class="list-row" href="' + href + '"><span class="t-body grow">' + label + '</span><span class="trail">' + (trail ? '<span class="t-body muted">' + trail + "</span>" : "") + icon("caret-right", 16) + "</span></a>";
    };
    var tiers = TIERS.map(function (t) {
      var v = state.tiers[t.id] || "Auto";
      return '<button class="tier-row" type="button" data-tier="' + t.id + '" aria-haspopup="dialog"><span class="row-text"><span class="t-body">' + t.label + '</span><span class="t-meta muted">' + t.hint + '</span></span><span class="trail"><span class="t-body">' + esc(v) + "</span>" + icon("caret-right", 16) + "</span></button>";
    }).join("");
    var body = '<div class="column page-pad sections">' +
      '<div class="stack stack-1">' +
        '<a class="list-row" href="' + url("key.html", { from: params.get("from") }) + '"><span class="t-body grow">AI Gateway key</span><span class="trail"><span class="t-body muted">••••••</span>' + icon("caret-right", 16) + '</span></a>' +
        '<div class="list-row is-static">' + '<span class="t-body grow">Model</span><span class="trail"><span class="t-body muted">vercel/auto</span></span></div>' +
        link(url("memory.html", { from: params.get("from") }), "bookmark-simple", "Memory") +
        link(url("usage.html", { from: params.get("from") }), "chart-bar", "Usage", "$1.23 of $5.00") +
        link(url("password.html", { from: params.get("from") }), "lock-key", "Password") +
        '<div class="list-row is-static">' + '<span class="t-body grow">Notifications</span><span class="trail"><button class="switch-hit" type="button" role="switch" aria-checked="' + (state.notify === false ? "false" : "true") + '" aria-label="Notifications" data-notify><span class="switch" aria-hidden="true" aria-checked="' + (state.notify === false ? "false" : "true") + '"></span></button></span></div>' +
      "</div>" +
      '<section class="section">' + sectionTitle("Appearance") + seg + "</section>" +
      '<section class="section" data-tiers>' + sectionTitle("Model per difficulty") + '<p class="t-meta muted">vercel/auto picks a model for each request. Choose a model to use for a difficulty instead.</p><div class="stack stack-1">' + tiers + "</div></section>" +
      '<p class="t-meta muted">Included credit resets monthly. Add your own key to go beyond $5.00.</p>' +
      "</div>";
    return shell("settings", header({ back: settingsBack(), title: "Settings" }), body, "", null, "subpage");
  }
  function renderMemory() {
    var card = function (meta, text, extra) { return '<article class="memory-card"><p class="t-meta muted">' + esc(meta) + '</p><p class="t-body">' + esc(text) + "</p>" + (extra ? '<p class="t-body muted">' + esc(extra) + "</p>" : "") + "</article>"; };
    var body = '<div class="column page-pad sections">' +
      '<section class="section">' + sectionTitle("Saved findings") + '<div class="stack stack-2">' +
        card("Project · busyboy-alpha", "Use pnpm. The lockfile is pnpm-lock.yaml.") +
        card("Everyone", "Write pull request descriptions in English.") +
      "</div></section>" +
      '<section class="section">' + sectionTitle("Retros") + '<div class="stack stack-2">' +
        card("Done · Fix sign-in redirect", "The fix was small and the test caught the old bug.", "Next time, check the redirect on mobile too.") +
      "</div></section></div>";
    return shell("memory", header({ back: { href: url("settings.html", { from: params.get("from") }), label: "Settings" }, title: "Memory" }), body, "", null, "subpage");
  }
  function renderUsage() {
    var rows = [
      { model: "anthropic/claude-sonnet-4.5", req: 84, tok: "412K", cost: 0.71 },
      { model: "openai/gpt-5.2", req: 37, tok: "188K", cost: 0.34 },
      { model: "google/gemini-3-pro", req: 12, tok: "64K", cost: 0.13 },
      { model: "xai/grok-4.7", req: 5, tok: "21K", cost: 0.05 }
    ];
    var tiers = [{ l: "Light", n: 61 }, { l: "Standard", n: 48 }, { l: "Advanced", n: 23 }, { l: "Frontier", n: 6 }];
    var stat = function (l, v) { return '<div class="stat"><span class="t-meta muted">' + l + '</span><span class="t-body strong num">' + v + "</span></div>"; };
    var body = '<div class="column page-pad sections">' +
      '<div class="stat-grid">' + stat("Today", "$0.18") + stat("7 days", "$0.64") + stat("30 days", "$1.23") + stat("All time", "$1.23") + "</div>" +
      '<section class="section">' + sectionTitle("By model") +
        '<table class="table" data-by-model><thead><tr><th scope="col">Model</th><th scope="col">Requests</th><th scope="col">Tokens</th><th scope="col">Cost</th></tr></thead><tbody>' +
        rows.map(function (r) { return "<tr><td>" + r.model + '</td><td>' + r.req + "</td><td>" + r.tok + "</td><td>$" + r.cost.toFixed(2) + "</td></tr>"; }).join("") +
        '</tbody><tfoot><tr><td>Total</td><td>138</td><td>685K</td><td>$1.23</td></tr></tfoot></table></section>' +
      '<section class="section">' + sectionTitle("Auto by difficulty") + '<div class="tier-counts">' + tiers.map(function (t) { return '<div class="stat"><span class="t-meta muted">' + t.l + '</span><span class="t-body strong num">' + t.n + "</span></div>"; }).join("") + "</div></section>" +
      '<p class="t-meta muted">Included credit: $1.23 of $5.00 used this month.</p>' +
      "</div>";
    return shell("usage", header({ back: { href: url("settings.html", { from: params.get("from") }), label: "Settings" }, title: "Usage" }), body, "", null, "subpage");
  }
  function renderPassword() {
    var body = '<div class="column page-pad sections"><form class="stack stack-4" data-password>' +
      '<label class="field"><span class="t-body strong">Current password</span><input class="input" type="password" autocomplete="current-password"></label>' +
      '<label class="field"><span class="t-body strong">New password</span><input class="input" type="password" autocomplete="new-password"></label>' +
      '<label class="field"><span class="t-body strong">Confirm new password</span><input class="input" type="password" autocomplete="new-password"></label>' +
      '<button class="btn btn-primary btn-block" type="submit">Save password</button></form></div>';
    return shell("password", header({ back: { href: url("settings.html", { from: params.get("from") }), label: "Settings" }, title: "Password" }), body, "", null, "subpage");
  }
  function renderKey() {
    var body = '<div class="column page-pad sections"><form class="stack stack-4" data-key>' +
      '<label class="field"><span class="t-body strong">AI Gateway API key</span><input class="input" type="password" placeholder="Paste your key" autocomplete="off"></label>' +
      '<p class="t-meta muted">Your key is stored encrypted. Leave it empty to use the included credit.</p>' +
      '<button class="btn btn-primary btn-block" type="submit">Save key</button></form></div>';
    return shell("key", header({ back: { href: url("settings.html", { from: params.get("from") }), label: "Settings" }, title: "AI Gateway key" }), body, "", null, "subpage");
  }

  /* ---------------- overlays ---------------- */
  var overlayRoot;
  function closeOverlay() {
    if (overlayRoot) { overlayRoot.remove(); overlayRoot = null; }
    document.querySelectorAll('[aria-expanded="true"][aria-haspopup]').forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
  }
  function mount(html) {
    closeOverlay();
    overlayRoot = document.createElement("div");
    overlayRoot.innerHTML = html;
    document.body.appendChild(overlayRoot);
    overlayRoot.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", closeOverlay); });
    return overlayRoot;
  }
  function openMenu(anchor, taskId, point) {
    var t = taskById(taskId);
    if (!t) return;
    var items = (cancellable(t) ? '<button role="menuitem" type="button" data-cancel="' + t.id + '">' + icon("x", 20, "muted") + "<span>Cancel</span></button>" : "") +
      '<button role="menuitem" type="button" class="danger" data-delete="' + t.id + '">' + icon("x-circle", 20) + "<span>Delete</span></button>";
    var root = mount('<div class="menu" role="menu" aria-label="Task actions">' + items + "</div>");
    var menu = root.querySelector(".menu");
    var mw = menu.offsetWidth, mh = menu.offsetHeight;
    var x, y;
    if (point) { x = point.x; y = point.y; }
    else { var r = anchor.getBoundingClientRect(); x = r.right - mw; y = r.bottom + 4; if (y + mh > window.innerHeight - 8) y = r.top - mh - 4; }
    x = Math.max(8, Math.min(x, window.innerWidth - mw - 8));
    y = Math.max(8, Math.min(y, window.innerHeight - mh - 8));
    menu.style.left = x + "px"; menu.style.top = y + "px";
    if (anchor) anchor.setAttribute("aria-expanded", "true");
    menu.querySelector("button").focus();
  }
  function openDeleteConfirm(taskId) {
    var t = taskById(taskId);
    var root = mount('<div class="dialog-layer"><div class="scrim" data-close></div><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="del-title">' +
      '<h2 class="t-section" id="del-title">Delete this task?</h2><p class="t-body muted">“' + esc(t.title) + '” will disappear from your lists.</p>' +
      '<div class="btn-pair"><button class="btn btn-secondary" type="button" data-close>Keep</button><button class="btn btn-danger" type="button" data-delete-confirm="' + t.id + '">Delete</button></div></div></div>');
    root.querySelector("[data-delete-confirm]").focus();
  }
  function openFilter() {
    var f = state.filter;
    var chip = function (attr, val, label, on) { return '<button class="chip" type="button" ' + attr + '="' + val + '" aria-pressed="' + on + '">' + esc(label) + "</button>"; };
    var root = mount('<div class="sheet-layer"><div class="scrim" data-close></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="filter-title" data-filter-sheet>' +
      '<div class="sheet-head"><h2 class="t-section" id="filter-title">Filter tasks</h2><button class="icon-btn" type="button" aria-label="Close filter" data-close>' + icon("x", 20) + "</button></div>" +
      '<div class="stack stack-2"><p class="t-body strong">Status</p><div class="filter-chips">' + chip("data-f-status", "", "All", !f.status) + GROUPS.map(function (g) { return chip("data-f-status", g.id, g.label, f.status === g.id); }).join("") + "</div></div>" +
      '<div class="stack stack-2"><p class="t-body strong">Project</p><div class="filter-chips">' + chip("data-f-project", "", "All", !f.project) + PROJECTS.map(function (p) { return chip("data-f-project", p.id, p.name, f.project === p.id); }).join("") + "</div></div>" +
      '<div class="btn-pair"><button class="btn btn-secondary" type="button" data-f-clear>Clear</button><button class="btn btn-neutral" type="button" data-close>Done</button></div>' +
      "</div></div>");
    root.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-f-status")) state.filter.status = b.getAttribute("data-f-status") || null;
      else if (b.hasAttribute("data-f-project")) state.filter.project = b.getAttribute("data-f-project") || null;
      else if (b.hasAttribute("data-f-clear")) state.filter = { status: null, project: null };
      else return;
      save(state);
      render();
      openFilter();
    });
  }
  function openTierPicker(tierId) {
    var tier = TIERS.filter(function (t) { return t.id === tierId; })[0];
    var cur = state.tiers[tierId] || "Auto";
    var opts = ["Auto"].concat(MODELS.filter(function (m) { return m !== "vercel/auto"; }));
    var root = mount('<div class="sheet-layer"><div class="scrim" data-close></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="tier-title" data-tier-sheet>' +
      '<div class="sheet-head"><h2 class="t-section" id="tier-title">' + tier.label + ' requests</h2><button class="icon-btn" type="button" aria-label="Close" data-close>' + icon("x", 20) + "</button></div>" +
      '<div class="picker-list">' + opts.map(function (m) {
        return '<button class="list-row" type="button" data-pick="' + esc(m) + '" aria-pressed="' + (cur === m) + '"><span class="t-body grow">' + esc(m === "Auto" ? "Auto (vercel/auto decides)" : m) + "</span>" + (cur === m ? '<span class="trail">' + icon("check-circle", 20, "c-success") + "</span>" : "") + "</button>";
      }).join("") + "</div></div></div>");
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]");
      if (!b) return;
      state.tiers[tierId] = b.getAttribute("data-pick");
      save(state);
      closeOverlay();
      render();
    });
  }
  var toastTimer;
  function toast(text) {
    var old = document.querySelector(".toast"); if (old) old.remove();
    var el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); el.textContent = text;
    document.body.appendChild(el);
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.remove(); }, 2200);
  }

  /* ---------------- render ---------------- */
  var screen = document.body.dataset.screen;
  function render() {
    var html;
    if (screen === "chat") html = renderChat();
    else if (screen === "tasks") html = renderTasks();
    else if (screen === "detail") html = renderDetail();
    else if (screen === "evidence") html = renderEvidence();
    else if (screen === "session") html = renderSession();
    else if (screen === "settings") html = renderSettings();
    else if (screen === "memory") html = renderMemory();
    else if (screen === "usage") html = renderUsage();
    else if (screen === "password") html = renderPassword();
    else if (screen === "key") html = renderKey();
    else html = renderChat();
    var app = document.getElementById("app");
    app.innerHTML = html;
    if (screen === "chat") {
      var sc = app.querySelector("[data-scroll]");
      sc.scrollTop = sc.scrollHeight;
      if (state.replyTo) { var ta = app.querySelector("textarea"); if (ta) ta.focus(); }
    }
  }

  function cardPrompt(id) {
    if (id === "plan") return "Should I start with this plan?";
    var c = CARDS.filter(function (x) { return x.id === id; })[0];
    return c ? c.prompt : "";
  }
  function cardOptions(id) {
    if (id === "plan") return ["Approve plan", "Edit plan", "Show research"];
    var c = CARDS.filter(function (x) { return x.id === id; })[0];
    return c ? c.options : [];
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("button, a");
    if (overlayRoot && e.target.isConnected && !overlayRoot.contains(e.target) && !(b && (b.hasAttribute("data-row-more") || b.hasAttribute("data-detail-more")))) closeOverlay();
    if (!b) return;
    if (b.hasAttribute("data-filter")) { openFilter(); return; }
    if (b.hasAttribute("data-row-more")) { var id = b.getAttribute("data-row-more"); if (overlayRoot && b.getAttribute("aria-expanded") === "true") { closeOverlay(); return; } openMenu(b, id); return; }
    if (b.hasAttribute("data-detail-more")) { var did = params.get("id") || TASKS[0].id; if (overlayRoot && b.getAttribute("aria-expanded") === "true") { closeOverlay(); return; } openMenu(b, did); return; }
    if (b.hasAttribute("data-cancel")) { var cid = b.getAttribute("data-cancel"); state.status[cid] = "canceled"; save(state); closeOverlay(); render(); toast("Task canceled"); return; }
    if (b.hasAttribute("data-delete")) { openDeleteConfirm(b.getAttribute("data-delete")); return; }
    if (b.hasAttribute("data-delete-confirm")) {
      var del = b.getAttribute("data-delete-confirm");
      state.removed[del] = "deleted"; save(state); closeOverlay();
      if (screen === "detail") { location.href = url("tasks.html"); return; }
      render(); toast("Task deleted"); return;
    }
    if (b.hasAttribute("data-tier")) { openTierPicker(b.getAttribute("data-tier")); return; }
    if (b.hasAttribute("data-theme-choice")) {
      var v = b.getAttribute("data-theme-choice");
      state.theme = v; save(state);
      if (v === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
      if (params.get("theme")) { params.delete("theme"); history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params.toString() : "")); }
      render(); return;
    }
    if (b.hasAttribute("data-notify")) { state.notify = state.notify === false; save(state); render(); return; }
    if (b.hasAttribute("data-skip")) { state.cards[b.getAttribute("data-skip")] = "skipped"; if (state.replyTo) state.replyTo = null; save(state); render(); return; }
    if (b.hasAttribute("data-card")) {
      var cardId = b.getAttribute("data-card");
      var opt = cardOptions(cardId)[Number(b.getAttribute("data-option"))];
      state.cards[cardId] = "answered";
      state.messages.push({ role: "user", text: opt });
      var replyText = cardId === "plan" ? (opt === "Approve plan" ? "Starting on the setup guide now." : opt === "Edit plan" ? "What should I change in the plan?" : "Research: new contributors need exact prerequisites and one command per step.") : "Got it. I’ll " + opt.charAt(0).toLowerCase() + opt.slice(1) + ".";
      state.messages.push({ role: "assistant", text: replyText });
      state.replyTo = null;
      save(state); render(); return;
    }
    if (b.hasAttribute("data-reply")) { state.replyTo = cardPrompt(b.getAttribute("data-reply")); render(); return; }
    if (b.hasAttribute("data-cancel-reply")) { state.replyTo = null; render(); return; }
    if (b.hasAttribute("data-attach")) { toast("Attachments are not part of this prototype"); return; }
    if (b.hasAttribute("data-verify")) {
      state.verified[b.getAttribute("data-verify")] = true;
      var pt = taskById(params.get("id"));
      if (pt && pt.verify === b.getAttribute("data-verify")) state.status[pt.id] = "done";
      save(state);
      if (b.hasAttribute("data-verify-back")) { location.href = url("detail.html", { id: b.getAttribute("data-verify-back") }); return; }
      render(); toast("Marked as verified"); return;
    }
    if (b.hasAttribute("data-connect-github")) { toast("GitHub connect is not part of this prototype"); return; }
    if (b.hasAttribute("data-shot")) { var v = document.querySelector("[data-shot-view]"); v.hidden = !v.hidden; if (!v.hidden) v.scrollIntoView({ block: "nearest" }); return; }
    if (b.hasAttribute("data-log")) { var l = document.querySelector("[data-log-view]"); l.hidden = !l.hidden; b.setAttribute("aria-expanded", String(!l.hidden)); return; }
  });
  document.addEventListener("contextmenu", function (e) {
    var item = e.target.closest(".task-item");
    if (!item) return;
    e.preventDefault();
    openMenu(null, item.getAttribute("data-task"), { x: e.clientX, y: e.clientY });
  });
  document.addEventListener("submit", function (e) {
    var f = e.target;
    e.preventDefault();
    if (f.hasAttribute("data-composer")) {
      var ta = f.querySelector("textarea");
      var text = ta.value.trim();
      if (!text) return;
      state.messages.push({ role: "user", text: text, quote: state.replyTo || null });
      state.messages.push({ role: "assistant", text: "Got it. I’ll take care of that." });
      state.replyTo = null;
      save(state); render();
    } else if (f.hasAttribute("data-password")) { toast("Password saved"); }
    else if (f.hasAttribute("data-key")) { toast("Key saved"); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && overlayRoot) closeOverlay();
    if (e.key === "Enter" && !e.shiftKey && e.target.matches(".composer textarea")) { e.preventDefault(); e.target.form.requestSubmit(); }
  });
  window.addEventListener("resize", closeOverlay);

  render();
})();
