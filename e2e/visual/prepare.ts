import type { Page } from "@playwright/test";

const FREEZE_CSS = `
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
  }
  nextjs-portal,
  [data-next-badge-root],
  [data-nextjs-toast],
  [data-nextjs-dev-overlay],
  #__next-build-watcher {
    display: none !important;
  }
`;

export async function freezeMotion(page: Page) {
  await page.addStyleTag({ content: FREEZE_CSS });
}

export async function applyTheme(page: Page, theme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: theme });
  await page.evaluate((value) => {
    document.documentElement.dataset.theme = value;
    document.documentElement.style.colorScheme = value;
  }, theme);
}

export async function maskDynamicText(page: Page) {
  await page.evaluate(() => {
    const stamp = /\b\d{1,2}:\d{2}(?::\d{2})?\b|\b\d+\s*(s|m|h|d|sec|min|mins|hour|hours|day|days)\s+ago\b/i;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.textContent && stamp.test(node.textContent)) nodes.push(node);
    }
    for (const node of nodes) {
      const parent = node.parentElement;
      if (!parent) continue;
      parent.setAttribute("data-visual-mask", "timestamp");
      parent.style.color = "transparent";
      parent.style.background = "#ff00aa";
    }
  });
}

export async function waitForFonts(page: Page) {
  await page.evaluate(() => document.fonts.ready);
}

export async function settleScreen(page: Page, theme: "light" | "dark") {
  await applyTheme(page, theme);
  await freezeMotion(page);
  await waitForFonts(page);
  await maskDynamicText(page);
  await page.evaluate(() => {
    const toggle = document.querySelector<HTMLElement>(
      "[data-testid='settings-notifications-toggle']",
    );
    if (!toggle) return;
    toggle.setAttribute("aria-checked", "true");
    toggle.querySelector(".switch")?.setAttribute("aria-checked", "true");
  });
  await page.mouse.move(0, 0);
}
