import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { settleScreen } from "./visual/prepare";
import {
  VISUAL_SCREENS,
  VISUAL_THEMES,
  VISUAL_VIEWPORTS,
  type VisualFixture,
} from "./visual/screens";

test.use({ githubConnected: false });

async function seed(page: Page): Promise<VisualFixture> {
  const response = await page.request.post("/api/tasks/test-visual-fixture");
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as VisualFixture;
}

async function openScreen(page: Page, screen: (typeof VISUAL_SCREENS)[number], fixture: VisualFixture) {
  await page.goto(screen.path(fixture));
  await expect(page.getByTestId("nav-tasks-needs-you")).toBeVisible();
  if (screen.ready === "chat") {
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(page.getByTestId("chat-stream")).toBeVisible();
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
    await expect(page.getByTestId("usage-panel")).toBeVisible();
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

test.describe("prototype visual regression", () => {
  test("each screen matches the prototype goldens", async ({ page }) => {
    test.setTimeout(300_000);
    const fixture = await seed(page);
    const failures: string[] = [];

    for (const viewport of VISUAL_VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of VISUAL_THEMES) {
        for (const screen of VISUAL_SCREENS) {
          const golden = `${screen.golden}-${viewport.name}-${theme}.png`;
          const goldenPath = path.join(process.cwd(), "e2e/visual/goldens", golden);
          expect(fs.existsSync(goldenPath), `missing golden ${golden}`).toBeTruthy();
          await openScreen(page, screen, fixture);
          await settleScreen(page, theme);
          if (screen.ready === "chat") {
            await page.getByTestId("chat-stream").evaluate((node) => {
              node.scrollTop = node.scrollHeight;
            });
          }
          try {
            await expect(page).toHaveScreenshot(golden, {
              maxDiffPixelRatio: 0.01,
              animations: "disabled",
              caret: "hide",
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            failures.push(`${screen.name} ${viewport.name} ${theme}: ${message.split("\n")[0]}`);
          }
        }
      }
    }

    expect(failures, failures.join("\n")).toEqual([]);
  });
});
