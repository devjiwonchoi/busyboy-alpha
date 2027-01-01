import { expect, type Page } from "@playwright/test";

export async function openMenu(page: Page) {
  await expect(page.getByTestId("bottom-nav")).toBeVisible();
}

export async function closeMenu(page: Page) {
  await expect(page.getByTestId("bottom-nav")).toBeVisible();
}

export async function openSettings(page: Page) {
  if (!page.url().match(/\/settings(?:\/|$|\?)/)) {
    const settings = page.getByTestId("settings-link");
    if (!(await settings.isVisible().catch(() => false))) {
      await page.goto("/");
    }
    await expect(settings).toBeVisible();
    await settings.click();
  }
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
  await page.getByTestId("nav-tasks").click();
  await expect(page.getByTestId("tasks-screen")).toBeVisible();
}

export async function openChatNav(page: Page) {
  await page.getByTestId("nav-chat").click();
  await expect(page.getByLabel("Message")).toBeVisible();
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
