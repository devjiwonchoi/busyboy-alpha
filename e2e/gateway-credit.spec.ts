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
    await expect(notice).toBeVisible({ timeout: 45_000 });
    await expect(notice).toContainText(
      "BusyBoy's shared credit is unavailable right now",
    );
    const action = notice.getByTestId("gateway-credit-action");
    await expect(action).toBeVisible();
    await expect(action).toHaveText("Add your AI Gateway key");
    await expect(action).toHaveAttribute("href", "/settings#ai-gateway-key");
    await action.click();
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
  });
});
