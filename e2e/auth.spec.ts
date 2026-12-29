import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";
const ALLOWED_EMAIL = "tester@example.com";
const BLOCKED_EMAIL = "blocked@example.com";
const PASSWORD = "correct-horse-battery";
const WRONG_PASSWORD = "wrong-password-value";

async function shot(page: Page, name: string) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

async function submitSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
}

async function expectSignInError(page: Page) {
  await expect(page).toHaveURL(/\/sign-in/);
  const error = page.getByTestId("sign-in-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("Error");
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
}

async function expectAuthenticatedChat(page: Page) {
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByLabel("Message")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("real Better Auth 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("redirects unauthenticated visitors from / to /sign-in", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: "BusyBoy" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
    await shot(page, "auth_unauthenticated_redirect.png");
  });

  test("rejects a non-allowlisted email and stays on /sign-in", async ({ page }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, BLOCKED_EMAIL, PASSWORD);
    await expectSignInError(page);
    await expect(page.getByTestId("sign-in-error")).not.toContainText(
      "Wrong password for this email.",
    );
    await expect(page.getByText("User already exists")).toHaveCount(0);
    await shot(page, "auth_allowlist_rejected.png");
  });

  test("signs up an allowlisted email and keeps the session after reload", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_signup_chat.png");

    await page.reload();
    await expectAuthenticatedChat(page);
    await expect(page).not.toHaveURL(/\/sign-in/);
    await shot(page, "auth_session_reload.png");
  });

  test("rejects a wrong password, then signs in from a fresh browser context", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();

    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, WRONG_PASSWORD);
    await expectSignInError(page);
    await expect(page.getByTestId("sign-in-error")).toContainText(
      "Wrong password for this email.",
    );
    await expect(page.getByText("User already exists")).toHaveCount(0);
    await shot(page, "auth_wrong_password.png");

    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_signin_success.png");
    await context.close();
  });
});
