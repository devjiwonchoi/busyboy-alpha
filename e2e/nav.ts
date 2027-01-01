import { expect, type Page } from "@playwright/test";

async function drawerBox(page: Page) {
  const drawer = page.getByTestId("app-drawer");
  if ((await drawer.count()) === 0) return null;
  return drawer.boundingBox();
}

async function drawerIsOpen(page: Page) {
  const box = await drawerBox(page);
  return Boolean(box && box.width >= 200 && box.x >= 0);
}

export async function openMenu(page: Page) {
  if (await drawerIsOpen(page)) return;
  const drawer = page.getByTestId("app-drawer");
  const menu = page.getByTestId("open-menu");
  if (await menu.isVisible()) {
    await menu.click();
  }
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId("drawer-chat")).toBeVisible();
  await expect.poll(async () => (await drawerBox(page))?.width ?? 0).toBeGreaterThan(200);
  await expect
    .poll(async () => (await drawerBox(page))?.x ?? -999)
    .toBeGreaterThanOrEqual(0);
}

export async function closeMenu(page: Page) {
  const drawer = page.getByTestId("app-drawer");
  if ((await drawer.count()) === 0) return;
  await page.keyboard.press("Escape");
  const closed = await drawer
    .waitFor({ state: "detached", timeout: 4_000 })
    .then(() => true)
    .catch(() => false);
  if (closed) return;
  await page.keyboard.press("Escape");
  const closedAgain = await drawer
    .waitFor({ state: "detached", timeout: 4_000 })
    .then(() => true)
    .catch(() => false);
  if (closedAgain) return;
  const backdrop = page.locator('[data-slot="drawer-backdrop"]');
  if ((await backdrop.count()) > 0) {
    await backdrop.click({ position: { x: 360, y: 420 }, force: true });
  }
  await expect(drawer).toHaveCount(0);
}

export async function openSettings(page: Page) {
  if (!page.url().match(/\/$/)) {
    await page.goto("/");
  }
  await expect(page.getByLabel("Message")).toBeVisible();
  await openMenu(page);
  const settings = page.getByTestId("settings-link");
  await expect(settings).toBeVisible();
  await settings.click();
  await expect(page.getByTestId("settings-screen")).toBeVisible();
}

export async function openModelSettings(page: Page) {
  const toggle = page.getByTestId("main-model-toggle");
  if (!(await toggle.isVisible())) {
    await page.getByTestId("settings-model-row").click();
  }
  await expect(toggle).toBeVisible();
}

export async function openGatewaySettings(page: Page) {
  const key = page.getByTestId("settings-gateway-key");
  if (!(await key.isVisible())) {
    await page.getByTestId("settings-gateway-row").click();
  }
  await expect(key).toBeVisible();
}

export async function openOverview(page: Page) {
  const menu = page.getByTestId("open-menu");
  const desktopDrawer = page.getByTestId("app-drawer");
  if ((await menu.isVisible()) || ((await desktopDrawer.count()) > 0 && (await desktopDrawer.isVisible()))) {
    await openMenu(page);
    await page.getByTestId("drawer-tasks").click();
  } else {
    await page.goto("/tasks");
  }
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
}

export async function openMemory(page: Page) {
  await openSettings(page);
  await page.getByTestId("settings-memory-link").click();
  await expect(page.getByTestId("memory-screen")).toBeVisible();
}

export async function openUsage(page: Page) {
  await openSettings(page);
  await page.getByTestId("settings-usage-link").click();
  await expect(page.getByTestId("usage-panel")).toBeVisible();
}
