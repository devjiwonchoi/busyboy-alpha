import { expect, test, type Page } from "./fixtures";
import { applyTheme, freezeMotion, waitForFonts } from "./visual/prepare";
import {
  VISUAL_SCREENS,
  VISUAL_THEMES,
  VISUAL_VIEWPORTS,
  type VisualFixture,
} from "./visual/screens";

test.use({ githubConnected: false });

type LayoutAudit = {
  violations: string[];
  column: { x: number; w: number; gutter: number } | null;
  headerSig: string | null;
  titleSig: string | null;
  sections: string[];
  signature: Array<{
    k: string;
    id: number;
    pid: number;
    top: number;
    bottom: number;
  }>;
};

async function seed(page: Page): Promise<VisualFixture> {
  const response = await page.request.post("/api/tasks/test-visual-fixture");
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as VisualFixture;
}

async function openScreen(page: Page, screen: (typeof VISUAL_SCREENS)[number], fixture: VisualFixture) {
  await page.goto(screen.path(fixture));
  await expect(page.getByTestId("bottom-nav")).toBeVisible();
  await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
  if (screen.ready === "chat") {
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(page.getByText("Write a local setup guide for new contributors.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve plan" })).toBeVisible();
    await expect(page.getByText("Connect Slack notifications")).toBeVisible();
    await page.getByTestId("chat-stream").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    return;
  }
  if (screen.ready === "tasks") {
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    return;
  }
  if (screen.ready === "detail") {
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await page.waitForFunction(() =>
      [...document.images].every((image) => image.complete),
    );
    return;
  }
  if (screen.ready === "evidence") {
    await expect(page.getByTestId("check-evidence")).toBeVisible();
    await expect(page.getByText("Loading check…")).toHaveCount(0);
    await page.waitForFunction(() =>
      [...document.images].every((image) => image.complete),
    );
    return;
  }
  if (screen.ready === "session") {
    await expect(page.getByTestId("step-session")).toBeVisible();
    await expect(page.getByText("Loading session…")).toHaveCount(0);
    await page.waitForFunction(() =>
      [...document.images].every((image) => image.complete),
    );
    return;
  }
  if (screen.ready === "settings") {
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-loading")).toHaveCount(0);
    await expect(page.getByTestId("settings-difficulty-models")).toBeVisible();
    await expect(page.getByText("Model per difficulty")).toBeVisible();
    return;
  }
  if (screen.ready === "usage") {
    await expect(page.getByTestId("usage-today")).toBeVisible();
    return;
  }
  if (screen.ready === "memory") {
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await expect(page.getByTestId("memory-loading")).toHaveCount(0);
    await expect(page.getByText("Use pnpm. The lockfile is pnpm-lock.yaml.")).toBeVisible();
    await expect(page.getByText("Write pull request descriptions in English.")).toBeVisible();
    await expect(page.getByTestId("memory-row").first()).toContainText(
      "Use pnpm. The lockfile is pnpm-lock.yaml.",
    );
    return;
  }
  if (screen.ready === "password") {
    await expect(page.getByTestId("password-screen")).toBeVisible();
    return;
  }
  await expect(page.getByTestId("key-screen")).toBeVisible();
  await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
}

async function audit(page: Page): Promise<LayoutAudit> {
  return page.evaluate(() => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      if (el.closest(".sr-only, [hidden], nextjs-portal")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const violations: string[] = [];
    const doc = document.scrollingElement;
    if (doc && doc.scrollHeight > window.innerHeight + 1) {
      violations.push("page body scrolls vertically");
    }
    if (doc && doc.scrollWidth > window.innerWidth + 1) {
      violations.push(`horizontal overflow on page: ${doc.scrollWidth} > ${window.innerWidth}`);
    }
    const scrollers = [...document.querySelectorAll("body *")].filter((el) => {
      if (!vis(el)) return false;
      const cs = getComputedStyle(el);
      const y = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      const x = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
      return y || x;
    });
    const bodies = [...document.querySelectorAll("[data-scroll], [data-scroll-container]")].filter(vis);
    if (bodies.length !== 1) violations.push(`expected one page-body, found ${bodies.length}`);
    const extra = scrollers.filter(
      (el) =>
        !el.hasAttribute("data-scroll") &&
        !el.hasAttribute("data-scroll-container") &&
        el.tagName !== "TEXTAREA",
    );
    if (extra.length) {
      violations.push(
        "extra scroll containers: " + extra.map((el) => String(el.className).split(" ")[0]).join(", "),
      );
    }
    if (scrollers.length > 1) violations.push(`${scrollers.length} scroll containers`);

    const cols = [...document.querySelectorAll(".column")].filter(vis);
    const colRects = cols.map((col) => {
      const r = col.getBoundingClientRect();
      const cs = getComputedStyle(col);
      return {
        x: r.left + parseFloat(cs.paddingLeft),
        w: r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
        gutter: parseFloat(cs.paddingLeft),
      };
    });
    for (const col of colRects) {
      if (
        colRects[0] &&
        (Math.abs(col.x - colRects[0].x) > 0.5 || Math.abs(col.w - colRects[0].w) > 0.5)
      ) {
        violations.push("columns differ within screen");
      }
    }

    const bar = [...document.querySelectorAll(".page-header-bar")].find(vis);
    const headerSig = bar
      ? [
          Math.round(bar.getBoundingClientRect().height),
          getComputedStyle(bar).display,
          getComputedStyle(bar).paddingLeft,
          getComputedStyle(bar).paddingRight,
          getComputedStyle(bar).backgroundColor,
        ].join("|")
      : null;
    if (!bar) violations.push("header bar missing");
    const title = [...document.querySelectorAll(".page-title")].find(vis);
    const titleSig = title
      ? (({ fontSize, lineHeight, fontWeight }) => [fontSize, lineHeight, fontWeight].join("|"))(
          getComputedStyle(title),
        )
      : null;
    const sections = [...document.querySelectorAll(".section-title, .group-label")]
      .filter(vis)
      .map((el) => {
        const cs = getComputedStyle(el);
        return [
          cs.fontSize,
          cs.lineHeight,
          cs.fontWeight,
          cs.color,
          cs.paddingTop,
          cs.paddingBottom,
          cs.display,
          cs.gap,
        ].join("|");
      });

    for (const el of document.querySelectorAll("body *")) {
      if (
        vis(el) &&
        el.scrollWidth > el.clientWidth + 1 &&
        /(auto|scroll|hidden)/.test(getComputedStyle(el).overflowX) &&
        getComputedStyle(el).textOverflow !== "ellipsis"
      ) {
        violations.push("horizontal overflow in ." + String(el.className).split(" ")[0]);
      }
      const r = el.getBoundingClientRect();
      if (vis(el) && (r.right > window.innerWidth + 1 || r.left < -1) && !el.closest("svg")) {
        violations.push("element outside viewport: " + el.tagName + "." + String(el.className).split(" ")[0]);
      }
    }

    const taps = [
      ...document.querySelectorAll(
        'a[href], button, input, textarea, select, [role="button"], [role="switch"], [role="menuitem"]',
      ),
    ].filter(vis);
    for (const el of taps) {
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) {
        violations.push(
          "tap target < 44: " +
            el.tagName +
            "[" +
            (el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 30) || "") +
            "] " +
            Math.round(r.width) +
            "x" +
            Math.round(r.height),
        );
      }
    }

    if (document.querySelector('[class*="sidebar"], [class~="rail"], [class*="rail-"], .pane-detail, .panes')) {
      violations.push("sidebar/pane element present");
    }
    const nav = document.querySelector(".app-nav, [data-testid='bottom-nav']");
    if (!nav || !vis(nav)) violations.push("bottom nav missing");
    else {
      const r = nav.getBoundingClientRect();
      if (r.bottom < window.innerHeight - 1 || r.width < window.innerWidth - 1) {
        violations.push("nav is not a full-width bottom bar");
      }
      if ([...nav.querySelectorAll(".nav-item, a")].some((item) => item.textContent?.trim())) {
        violations.push("nav is not icon-only");
      }
    }
    const phosphor = [...document.querySelectorAll("svg")].filter(
      (svg) => /phosphor/i.test(svg.outerHTML) || svg.hasAttribute("data-weight"),
    );
    if (phosphor.length) violations.push("Phosphor icon present");

    const all = [...document.querySelectorAll(".app-shell, .app-shell *")];
    const visible = all.filter((el) => vis(el) && !el.closest("svg"));
    const visibleIndex = new Map(visible.map((el, i) => [el, i]));
    const signature = visible
      .map((el) => {
        const r = el.getBoundingClientRect();
        let par = el.parentElement;
        while (par && !visibleIndex.has(par)) par = par.parentElement;
        const className =
          el.className && typeof el.className === "object" && "baseVal" in el.className
            ? String((el.className as SVGAnimatedString).baseVal)
            : String(el.className);
        return {
          k:
            el.tagName +
            "." +
            className.trim() +
            (el.children.length ? "" : "{" + (el.textContent ?? "").trim().slice(0, 40) + "}"),
          id: visibleIndex.get(el) ?? -1,
          pid: par ? (visibleIndex.get(par) ?? -1) : -1,
          top: r.top,
          bottom: r.bottom,
        };
      });
    for (const el of all) {
      if (getComputedStyle(el).order !== "0") {
        violations.push("CSS reordering on " + el.tagName + "." + String(el.className).split(" ")[0]);
      }
    }

    return {
      violations: [...new Set(violations)],
      column: colRects[0] ?? null,
      headerSig,
      titleSig,
      sections,
      signature,
    };
  });
}

test.describe("prototype layout rules", () => {
  test("every screen keeps one column, one scroller, and the same structure at every width", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const fixture = await seed(page);
    const results = new Map<string, LayoutAudit>();
    const failures: string[] = [];

    for (const viewport of VISUAL_VIEWPORTS) {
      for (const theme of VISUAL_THEMES) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        for (const screen of VISUAL_SCREENS) {
          await openScreen(page, screen, fixture);
          await applyTheme(page, theme);
          await freezeMotion(page);
          await waitForFonts(page);
          if (screen.ready === "chat") {
            await page.getByTestId("chat-stream").evaluate((node) => {
              node.scrollTop = node.scrollHeight;
            });
          }
          const sample = await audit(page);
          if (sample.column && Math.abs(sample.column.gutter - viewport.gutter) > 0.5) {
            sample.violations.push(`gutter ${sample.column.gutter} != ${viewport.gutter}`);
          }
          results.set(`${viewport.name}/${theme}/${screen.name}`, sample);
          if (sample.violations.length) {
            failures.push(
              `${screen.name} ${viewport.name} ${theme}: ${sample.violations.join("; ")}`,
            );
          }
        }

        const screenSamples = VISUAL_SCREENS.map((screen) => ({
          name: screen.name,
          sample: results.get(`${viewport.name}/${theme}/${screen.name}`)!,
        }));
        const columns = new Map<string, string[]>();
        for (const row of screenSamples) {
          const key = row.sample.column
            ? `${Math.round(row.sample.column.x)}/${Math.round(row.sample.column.w)}`
            : "none";
          columns.set(key, [...(columns.get(key) ?? []), row.name]);
        }
        if (columns.size !== 1) {
          failures.push(
            `${viewport.name} ${theme}: column differs: ${[...columns]
              .map(([key, names]) => `${key} <- ${names.join(",")}`)
              .join(" | ")}`,
          );
        }
        const headers = new Map<string, string[]>();
        for (const row of screenSamples) {
          const key = row.sample.headerSig ?? "missing";
          headers.set(key, [...(headers.get(key) ?? []), row.name]);
        }
        if (headers.size !== 1) {
          failures.push(
            `${viewport.name} ${theme}: header differs: ${[...headers]
              .map(([key, names]) => `${key} <- ${names.join(",")}`)
              .join(" | ")}`,
          );
        }
        const sections = new Map<string, string[]>();
        for (const row of screenSamples) {
          for (const style of row.sample.sections) {
            sections.set(style, [...(sections.get(style) ?? []), row.name]);
          }
        }
        if (sections.size > 1) {
          failures.push(
            `${viewport.name} ${theme}: section header styles differ: ${[...sections]
              .map(([key, names]) => `${key} <- ${[...new Set(names)].join(",")}`)
              .join(" | ")}`,
          );
        }
        const titles = new Set(
          screenSamples
            .filter((row) => row.name !== "evidence")
            .map((row) => row.sample.titleSig)
            .filter(Boolean),
        );
        if (titles.size > 1) {
          failures.push(`${viewport.name} ${theme}: title styles differ: ${[...titles].join(" | ")}`);
        }
      }
    }

    for (const theme of VISUAL_THEMES) {
      for (const screen of VISUAL_SCREENS) {
        const sigs = VISUAL_VIEWPORTS.map(
          (viewport) => results.get(`${viewport.name}/${theme}/${screen.name}`)!.signature,
        );
        const keys = sigs.map((sig) => sig.map((el) => el.k).join("\n"));
        const sameSet = keys.every((key) => key === keys[0]);
        const orders = sigs.map((sig) => {
          const pathById = new Map<number, string>();
          const seen = new Map<string, number>();
          for (const el of sig) {
            const parentPath = pathById.get(el.pid) ?? "root";
            const stamp = `${parentPath}/${el.k}`;
            const n = seen.get(stamp) ?? 0;
            seen.set(stamp, n + 1);
            pathById.set(el.id, `${stamp}#${n}`);
          }
          const byParent = new Map<number, typeof sig>();
          for (const el of sig) {
            const kids = byParent.get(el.pid) ?? [];
            kids.push(el);
            byParent.set(el.pid, kids);
          }
          const out: string[] = [];
          for (const [pid, kids] of byParent) {
            const parentPath = pathById.get(pid) ?? "root";
            for (let a = 0; a < kids.length; a += 1) {
              for (let b = a + 1; b < kids.length; b += 1) {
                const A = kids[a]!;
                const B = kids[b]!;
                const overlap = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
                if (overlap > 1) continue;
                const left = pathById.get(A.id) ?? A.k;
                const right = pathById.get(B.id) ?? B.k;
                out.push(`${parentPath}:${left}${A.top < B.top ? "<" : ">"}${right}`);
              }
            }
          }
          return out.sort().join("\n");
        });
        const sameOrder = orders.every((key) => key === orders[0]);
        if (!sameSet || !sameOrder) {
          failures.push(
            `${screen.name} ${theme}: rendered structure differs across widths${
              sameSet ? " (order)" : " (elements)"
            }`,
          );
        }
      }
    }

    expect(failures, failures.join("\n")).toEqual([]);
  });
});
