import { expect, type Page } from "@playwright/test";

export async function openMenu(page: Page) {
  const drawer = page.getByTestId("app-drawer");
  if (await drawer.isVisible().catch(() => false)) return;
  await page.getByTestId("open-menu").click();
  await expect(drawer).toBeVisible();
}

export async function closeMenu(page: Page) {
  const drawer = page.getByTestId("app-drawer");
  if (!(await drawer.isVisible().catch(() => false))) return;
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
}

export async function openSettings(page: Page) {
  if (!page.url().match(/\/$/)) {
    await page.goto("/");
  }
  await expect(page.getByLabel("Message")).toBeVisible();
  await openMenu(page);
  await page.getByTestId("settings-link").click();
}

export async function openOverview(page: Page) {
  await openMenu(page);
  await page.getByTestId("drawer-overview").click();
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
}

export async function openMemory(page: Page) {
  await openMenu(page);
  await page.getByTestId("memory-link").click();
  await expect(page.getByTestId("memory-screen")).toBeVisible();
}

export async function openUsage(page: Page) {
  await openMenu(page);
  await page.getByTestId("usage-link").click();
  await expect(page.getByTestId("usage-panel")).toBeVisible();
}
