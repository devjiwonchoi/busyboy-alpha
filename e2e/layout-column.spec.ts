import { expect, test, type Page } from "./fixtures";

const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

const screens = ["chat", "tasks", "task-detail", "settings"] as const;

type ScreenName = (typeof screens)[number];

type LayoutSample = {
  columnLeft: number;
  columnRight: number;
  headerLeft: number;
  headerRight: number;
  headerHeight: number;
  titleLeft: number | null;
  titleCentered: boolean | null;
  sectionStyles: string[];
};

async function openScreen(page: Page, screen: ScreenName, taskRef: number) {
  if (screen === "chat") {
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(page.getByTestId("app-header-title")).toHaveText("BusyBoy");
    return;
  }
  if (screen === "tasks") {
    await page.goto("/tasks");
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    await expect(page.getByTestId("needs-you-section")).toBeVisible();
    await expect(page.getByTestId("page-title")).toHaveText("Tasks");
    await expect(page.getByTestId("tasks-filter")).toBeVisible();
    await expect(page.getByTestId("settings-link")).toBeVisible();
    return;
  }
  if (screen === "settings") {
    await page.goto("/settings");
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-loading")).toHaveCount(0);
    await expect(page.getByTestId("page-title")).toHaveText("Settings");
    await expect(page.getByTestId("settings-back")).toBeVisible();
    return;
  }
  await page.goto(`/tasks/${taskRef}`);
  await expect(page.getByTestId("task-detail")).toBeVisible();
  await expect(page.getByTestId("page-title")).toBeVisible();
  await expect(page.getByTestId("task-tasks-back")).toBeVisible();
}

async function sampleLayout(page: Page): Promise<LayoutSample> {
  return page.evaluate(() => {
    const visible = (node: Element) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const bars = [...document.querySelectorAll("[data-testid='page-header-bar']")].filter(visible);
    const bar = bars[0];
    const columns = [...document.querySelectorAll(".column")].filter((node) => {
      if (!visible(node)) return false;
      return !node.closest("[data-testid='page-header-bar'], .page-title-row, .sticky-action");
    });
    const column = columns[0];
    const title = [...document.querySelectorAll("[data-testid='page-title']")].find(visible);
    const barTitle = [...document.querySelectorAll("[data-testid='app-header-title']")].find(visible);
    const sections = [...document.querySelectorAll("[data-section-header]")].filter(visible);
    if (!bar || !column) {
      throw new Error("missing header bar or content column");
    }
    const barBox = bar.getBoundingClientRect();
    const columnBox = column.getBoundingClientRect();
    let titleCentered: boolean | null = null;
    if (barTitle && barTitle.textContent?.trim()) {
      const titleBox = barTitle.getBoundingClientRect();
      const barCenter = barBox.left + barBox.width / 2;
      const titleCenter = titleBox.left + titleBox.width / 2;
      titleCentered = Math.abs(titleCenter - barCenter) < 2;
    }
    return {
      columnLeft: Math.round(columnBox.left),
      columnRight: Math.round(columnBox.right),
      headerLeft: Math.round(barBox.left),
      headerRight: Math.round(barBox.right),
      headerHeight: Math.round(barBox.height),
      titleLeft: title ? Math.round(title.getBoundingClientRect().left) : null,
      titleCentered,
      sectionStyles: sections.map((node) => {
        const style = getComputedStyle(node);
        return [
          style.fontSize,
          style.lineHeight,
          style.fontWeight,
          style.color,
          style.paddingTop,
          style.paddingBottom,
        ].join("|");
      }),
    };
  });
}

test.describe("one content column and shared headers", () => {
  test("chat, tasks, task detail, and settings share column edges, title x, and section headers", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const seeded = await page.request.post("/api/tasks/test-detail-fixture");
    expect(seeded.ok()).toBeTruthy();
    const fixture = (await seeded.json()) as { task: { refNumber: number } };

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const samples = new Map<ScreenName, LayoutSample>();

      for (const screen of screens) {
        await openScreen(page, screen, fixture.task.refNumber);
        await expect(page.getByTestId("tasks-panes")).toHaveCount(0);
        const sample = await sampleLayout(page);
        samples.set(screen, sample);
        expect(sample.headerLeft, `${screen} ${viewport.name} header aligns to column`).toBe(
          sample.columnLeft,
        );
        expect(sample.headerRight, `${screen} ${viewport.name} header aligns to column`).toBe(
          sample.columnRight,
        );
        expect(sample.headerHeight, `${screen} ${viewport.name} bar height`).toBe(56);
      }

      const chat = samples.get("chat")!;
      expect(chat.titleCentered, `chat ${viewport.name} BusyBoy is centered`).toBe(true);

      const titleLefts = (["tasks", "task-detail", "settings"] as const).map(
        (screen) => samples.get(screen)!.titleLeft,
      );
      expect(titleLefts.every((value) => value !== null)).toBe(true);
      expect(new Set(titleLefts).size, `${viewport.name} title x`).toBe(1);

      const columnLefts = screens.map((screen) => samples.get(screen)!.columnLeft);
      const columnRights = screens.map((screen) => samples.get(screen)!.columnRight);
      expect(new Set(columnLefts).size, `${viewport.name} column left`).toBe(1);
      expect(new Set(columnRights).size, `${viewport.name} column right`).toBe(1);

      const sectionStyles = screens.flatMap((screen) => samples.get(screen)!.sectionStyles);
      expect(samples.get("tasks")!.sectionStyles.length, "tasks section header").toBeGreaterThan(0);
      expect(
        samples.get("task-detail")!.sectionStyles.length,
        "detail section header",
      ).toBeGreaterThan(0);
      expect(samples.get("settings")!.sectionStyles.length, "settings section header").toBeGreaterThan(
        0,
      );
      expect(new Set(sectionStyles).size, `${viewport.name} section header styles`).toBe(1);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/tasks?view=all");
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
    await page.getByTestId("task-row").first().click();
    await expect(page.getByTestId("task-detail")).toBeVisible();
    await expect(page).toHaveURL(/\/tasks\/\d+/);
    await expect(page.getByTestId("tasks-panes")).toHaveCount(0);
  });
});
