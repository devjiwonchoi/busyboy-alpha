import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import {
  collectDesignViolations,
  filterAllowlisted,
  formatDesignReport,
  type DesignAllowlist,
  type DesignViolation,
} from "./design-rules-audit";

const allowlist = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e/design-rules-allowlist.json"), "utf8"),
) as DesignAllowlist;

const viewports = [
  { name: "390x844", width: 390, height: 844, gutter: 16, column: 720, wide: 1120 },
  { name: "768x1024", width: 768, height: 1024, gutter: 24, column: 720, wide: 1120 },
  { name: "1280x800", width: 1280, height: 800, gutter: 32, column: 720, wide: 1120 },
] as const;

const schemes = ["light", "dark"] as const;

async function openScreen(page: Page, screen: "chat" | "tasks" | "task-detail" | "settings") {
  if (screen === "chat") {
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    return;
  }
  if (screen === "tasks") {
    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    return;
  }
  if (screen === "settings") {
    await page.goto("/settings");
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-loading")).toHaveCount(0);
    return;
  }
  const seeded = await page.request.post("/api/tasks/test-detail-fixture");
  expect(seeded.ok()).toBeTruthy();
  const fixture = (await seeded.json()) as { task: { refNumber: number } };
  await page.goto(`/tasks/${fixture.task.refNumber}`);
  await expect(page.getByTestId("task-detail")).toBeVisible();
}

test.describe("design rules harness", () => {
  test("reports header, column, tap, and primary-button layout violations", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    expect(allowlist.mode === "warn" || allowlist.mode === "error").toBeTruthy();
    for (const exception of allowlist.exceptions) {
      expect(exception.comment?.trim().length ?? 0).toBeGreaterThan(0);
    }

    const found: DesignViolation[] = [];
    const headerSigs = new Map<string, Map<string, string[]>>();
    for (const screen of ["chat", "tasks", "task-detail", "settings"] as const) {
      for (const viewport of viewports) {
        for (const scheme of schemes) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.emulateMedia({ colorScheme: scheme });
          await openScreen(page, screen);
          const label = `${screen} · ${viewport.name} · ${scheme}`;
          const violations = await page.evaluate(collectDesignViolations, label);
          found.push(...violations);
          const layout = await page.evaluate(
            ({ column, wide, gutter, viewportWidth }) => {
              const visible = (node: Element) => {
                const rect = node.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              };
              const bars = [...document.querySelectorAll("[data-testid='page-header-bar']")];
              const bar = bars.find(visible);
              const header = bar
                ? {
                    height: Math.round(bar.getBoundingClientRect().height),
                    padding: [
                      getComputedStyle(bar).paddingTop,
                      getComputedStyle(bar).paddingRight,
                      getComputedStyle(bar).paddingBottom,
                      getComputedStyle(bar).paddingLeft,
                    ].join(" "),
                  }
                : null;
              const columns = [...document.querySelectorAll(".column, .column-wide, .max-w-ui-page")]
                .filter(visible)
                .map((node) => {
                  const wideColumn = node.classList.contains("column-wide");
                  const max = wideColumn ? wide : column;
                  const allowed = Math.min(viewportWidth, max + (node.classList.contains("column") || wideColumn ? gutter * 2 : 0));
                  return {
                    selector: node.classList.contains("column-wide")
                      ? ".column-wide"
                      : node.classList.contains("column")
                        ? ".column"
                        : ".max-w-ui-page",
                    width: Math.round(node.getBoundingClientRect().width),
                    allowed,
                  };
                });
              return { header, columns };
            },
            {
              column: viewport.column,
              wide: viewport.wide,
              gutter: viewport.gutter,
              viewportWidth: viewport.width,
            },
          );
          const group = `${viewport.name} · ${scheme}`;
          if (!layout.header) {
            found.push({
              screen: label,
              selector: "[data-testid=\"page-header-bar\"]",
              property: "header",
              value: "missing",
              allowed: "identical header height and padding",
            });
          } else {
            const signature = `${layout.header.height}px | ${layout.header.padding}`;
            if (!headerSigs.has(group)) headerSigs.set(group, new Map());
            const bucket = headerSigs.get(group)!;
            const screens = bucket.get(signature) ?? [];
            screens.push(screen);
            bucket.set(signature, screens);
          }
          for (const column of layout.columns) {
            if (column.width > column.allowed + 1) {
              found.push({
                screen: label,
                selector: column.selector,
                property: "column-max-width",
                value: `${column.width}px`,
                allowed: `<= ${column.allowed}px`,
              });
            }
          }
        }
      }
    }

    for (const [group, signatures] of headerSigs) {
      if (signatures.size <= 1) continue;
      const summary = [...signatures.entries()]
        .map(([signature, screens]) => `${screens.join(", ")} = ${signature}`)
        .join("; ");
      found.push({
        screen: group,
        selector: "[data-testid=\"page-header-bar\"]",
        property: "header-height-padding",
        value: summary,
        allowed: "identical header height and padding across screens",
      });
    }

    const remaining = filterAllowlisted(found, allowlist);
    const report = formatDesignReport(remaining);
    console.log(report);
    await test.info().attach("design-rules-report", {
      body: report,
      contentType: "text/plain",
    });

    const fail =
      allowlist.mode === "error" || process.env.DESIGN_RULES_HARNESS === "error";
    if (fail) {
      expect(remaining, report).toEqual([]);
    }
  });
});
