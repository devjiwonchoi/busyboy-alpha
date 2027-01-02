import { expect, test } from "./fixtures";

test.describe("gateway 402 recovery 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, githubConnected: false });

  test("shows a shared-credit recovery action when Gateway returns 402", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.getByLabel("Message").fill("Hello __BUSYBOY_FORCE_GATEWAY_402__");
    await page.getByRole("button", { name: "Send" }).click();

    const notice = page.getByTestId("gateway-credit-notice");
    await expect(notice).toBeVisible({ timeout: 8_000 });
    await expect(notice).toContainText(
      "BusyBoy's shared credit is unavailable right now",
    );
    const action = notice.getByTestId("gateway-credit-action");
    await expect(action).toBeVisible();
    await expect(action).toHaveText("Add your AI Gateway key");
    await expect(action).toHaveAttribute("href", "/settings#ai-gateway-key");
    await expect(page.getByTestId("chat-history-error")).toHaveCount(0);
    await expect(page.getByTestId("chat-history-retry")).toHaveCount(0);
    await expect(page.getByText("Could not load chat")).toHaveCount(0);
    await expect(
      page.getByTestId("reply-status-row").filter({ hasText: "Working on it" }),
    ).toHaveCount(0);
    await action.click();
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
  });

  test("shows the 402 recovery action live after the first history load fails", async ({
    page,
  }) => {
    await page.route("**/api/messages**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const isHistoryGet =
        request.method() === "GET" &&
        !url.searchParams.has("afterSeq") &&
        url.searchParams.get("cursor") !== "1" &&
        !url.searchParams.has("beforeSeq");
      if (isHistoryGet) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "unavailable" }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await expect(page.getByTestId("chat-history-error")).toBeVisible();
    await page.getByLabel("Message").fill("Hello __BUSYBOY_FORCE_GATEWAY_402__");
    await page.getByRole("button", { name: "Send" }).click();

    const notice = page.getByTestId("gateway-credit-notice");
    await expect(notice).toBeVisible({ timeout: 8_000 });
    await expect(notice).toContainText(
      "BusyBoy's shared credit is unavailable right now",
    );
    await expect(notice.getByTestId("gateway-credit-action")).toBeVisible();
    await expect(
      page.getByTestId("reply-status-row").filter({ hasText: "Working on it" }),
    ).toHaveCount(0);
  });
});
