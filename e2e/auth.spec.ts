import { expect, test, type Page } from "@playwright/test";
import { openGatewaySettings, openSettings } from "./nav";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";
const ALLOWED_EMAIL = "tester@example.com";
const BLOCKED_EMAIL = "blocked@example.com";
const NOT_INVITED_EMAIL = "not-invited@example.com";
const PASSWORD = "correct-horse-battery";
const INVITE_MESSAGE = "This email isn't invited yet. Ask for an invite.";
const WRONG_PASSWORD = "wrong-password-value";

async function shot(page: Page, name: string) {
  try {
    fs.mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
  } catch {
    fs.mkdirSync("test-results", { recursive: true });
    await page.screenshot({
      path: path.join("test-results", name),
      fullPage: true,
    });
  }
}

async function submitSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
}

async function expectSignInError(page: Page) {
  await expect(page).toHaveURL(/\/sign-in/);
  const error = page.getByTestId("sign-in-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toHaveAttribute("aria-live", "assertive");
  await expect(error).toHaveAttribute("data-slot", "field-error");
  await expect(error.locator("strong")).toHaveCount(0);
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

  test("redirects unauthenticated visitors from app routes to /sign-in", async ({
    page,
  }) => {
    for (const path of ["/settings", "/settings/password", "/usage", "/tasks", "/tasks/1", "/memory", "/projects", "/projects/demo"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in/);
    }
  });

  test("toggles password visibility on the sign-in form", async ({ page }) => {
    const typed = "visible-password-check";
    await page.goto("/sign-in");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill(typed);
    await expect(password).toHaveAttribute("type", "password");
    await expect(password).toHaveValue(typed);

    const show = page.getByRole("button", { name: "Show password" });
    await expect(show).toHaveAttribute("aria-pressed", "false");
    await show.click();

    await expect(password).toHaveAttribute("type", "text");
    await expect(password).toHaveValue(typed);
    const hide = page.getByRole("button", { name: "Hide password" });
    await expect(hide).toHaveAttribute("aria-pressed", "true");
    await shot(page, "auth_password_visible.png");

    await hide.click();
    await expect(password).toHaveAttribute("type", "password");
    await expect(password).toHaveValue(typed);
    await expect(page.getByRole("button", { name: "Show password" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await shot(page, "auth_password_hidden.png");
  });

  test("rejects a non-allowlisted email and stays on /sign-in", async ({ page }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, BLOCKED_EMAIL, PASSWORD);
    await expectSignInError(page);
    await expect(page.getByText("User already exists")).toHaveCount(0);
    await shot(page, "auth_allowlist_rejected.png");
  });

  test("rejects a provisioned non-allowlisted user with an invite message and no session", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, NOT_INVITED_EMAIL, PASSWORD);
    await expectSignInError(page);
    await expect(page.getByTestId("sign-in-error")).toHaveText(INVITE_MESSAGE);
    await expect(page.getByRole("heading", { name: "BusyBoy" })).toBeVisible();
    await expect(page.getByLabel("Message")).toHaveCount(0);
    await shot(page, "auth_provisioned_not_invited.png");

    const session = await page.request.get("/api/session");
    expect(session.status()).toBe(401);

    const cookies = await page.context().cookies();
    expect(
      cookies.some(
        (cookie) =>
          cookie.name.includes("session_token") && Boolean(cookie.value),
      ),
    ).toBe(false);

    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("rejects public sign-up for an unused allowlisted email", async ({
    page,
  }) => {
    const response = await page.request.post("/api/auth/sign-up/email", {
      data: {
        email: "other@example.com",
        password: PASSWORD,
        name: "Outsider",
      },
    });
    expect(response.status()).toBeGreaterThanOrEqual(400);
    const session = await page.request.get("/api/session");
    expect(session.status()).toBe(401);
    await shot(page, "auth_signup_rejected.png");
  });

  test("signs in the provisioned allowlisted user and keeps the session after reload", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_signin_chat.png");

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
    await expect(page.getByTestId("sign-in-error")).toHaveText(
      "Wrong password for this email.",
    );
    await expect(page.getByText("User already exists")).toHaveCount(0);
    await shot(page, "auth_wrong_password.png");

    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_signin_success.png");
    await context.close();
  });

  test("saves a personal AI Gateway key, shows the masked status, and clears it", async ({
    page,
  }) => {
    const plaintext = "vck_e2e_user_key_wxyz";
    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);

    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("settings-loading")).toHaveCount(0);
    await openGatewaySettings(page);
    await expect(page.getByTestId("settings-gateway-key")).toBeVisible();
    await expect(page.getByTestId("settings-gateway-key-status")).toHaveText(
      "Using default",
    );

    const keyInput = page.getByTestId("settings-gateway-key-input");
    await keyInput.fill("bad key");
    await page.getByTestId("settings-gateway-key-save").click();
    const keyError = page.getByTestId("settings-gateway-key-error");
    await expect(keyError).toHaveText(
      "AI Gateway API key cannot contain whitespace",
    );
    await expect(keyError).toHaveAttribute("role", "alert");
    await expect(keyError).toHaveAttribute("aria-live", "assertive");
    await expect(keyError).toHaveAttribute("data-slot", "field-error");
    await expect(keyError.locator("strong")).toHaveCount(0);

    await keyInput.fill(plaintext);
    await expect(keyInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show AI Gateway API key" }).click();
    await expect(keyInput).toHaveAttribute("type", "text");
    await expect(keyInput).toHaveValue(plaintext);
    await expect(
      page.getByRole("button", { name: "Hide AI Gateway API key" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Hide AI Gateway API key" }).click();
    await expect(keyInput).toHaveAttribute("type", "password");
    await expect(page.getByTestId("settings-gateway-key-save")).toBeEnabled();
    await page.getByTestId("settings-gateway-key-save").click();
    await expect(page.getByTestId("settings-saved")).toHaveText("Saved");
    await page.getByTestId("settings-gateway-key").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("settings-gateway-key-status")).toHaveText(
      "Using your key ••••wxyz",
    );
    await expect(page.getByTestId("settings-gateway-key-input")).toHaveValue("");
    await expect(page.getByTestId("settings-screen")).not.toContainText(plaintext);

    const saved = await page.request.get("/api/settings");
    expect(saved.ok()).toBe(true);
    const savedBody = (await saved.json()) as Record<string, unknown>;
    expect(savedBody.aiGatewayKeyConfigured).toBe(true);
    expect(savedBody.aiGatewayKeySuffix).toBe("wxyz");
    expect(JSON.stringify(savedBody)).not.toContain(plaintext);
    await shot(page, "auth_settings_gateway_key_saved.png");

    await page.getByTestId("settings-gateway-key-clear").click();
    await expect(page.getByTestId("settings-gateway-key-status")).toHaveText(
      "Using default",
    );
    const cleared = await page.request.get("/api/settings");
    expect(cleared.ok()).toBe(true);
    expect(
      ((await cleared.json()) as { aiGatewayKeyConfigured: boolean })
        .aiGatewayKeyConfigured,
    ).toBe(false);
    await shot(page, "auth_settings_gateway_key_cleared.png");
  });

  test("opens /settings after sign-in, survives refresh, and returns to chat", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await expectAuthenticatedChat(page);

    await page.goto("/settings");
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await openGatewaySettings(page);
    await expect(page.getByTestId("settings-gateway-key")).toBeVisible();
    await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
    await shot(page, "auth_settings_direct.png");

    await page.reload();
    await expect(page).toHaveURL(/\/settings$/);
    await openGatewaySettings(page);
    await expect(page.getByTestId("settings-gateway-key")).toBeVisible();
    await expect(page.getByTestId("settings-gateway-key-input")).toBeVisible();
    await shot(page, "auth_settings_refresh.png");

    await page.goto("/");
    await expectAuthenticatedChat(page);
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_settings_back_to_chat.png");
  });

  test("changes password for an isolated user, then signs in with the new password", async ({
    browser,
  }) => {
    const email = "password@example.com";
    const oldPassword = PASSWORD;
    const newPassword = "new-correct-horse-battery";
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();

    await page.goto("/sign-in");
    await submitSignIn(page, email, oldPassword);
    await expectAuthenticatedChat(page);

    await openSettings(page);
    await expect(page.getByTestId("settings-password-link")).toBeVisible();
    await page.getByTestId("settings-password-link").click();
    await expect(page).toHaveURL(/\/settings\/password$/);
    await expect(page.getByTestId("password-screen")).toBeVisible();
    await expect(page.getByTestId("password-back")).toHaveText("‹Settings");

    await page.getByTestId("change-password-current").fill(oldPassword);
    await page.getByTestId("change-password-new").fill("short");
    await page.getByTestId("change-password-confirm").fill("short");
    await page.getByTestId("change-password-save").click();
    const tooShort = page.getByTestId("change-password-error");
    await expect(tooShort).toBeVisible();
    await expect(tooShort).toHaveText("Password must be at least 8 characters.");
    await expect(tooShort).toHaveAttribute("role", "alert");

    await page.getByTestId("change-password-new").fill(newPassword);
    await page.getByTestId("change-password-confirm").fill("mismatch-password");
    await page.getByTestId("change-password-save").click();
    const mismatch = page.getByTestId("change-password-error");
    await expect(mismatch).toBeVisible();
    await expect(mismatch).toHaveText("New passwords do not match.");

    await page.getByTestId("change-password-current").fill(WRONG_PASSWORD);
    await page.getByTestId("change-password-new").fill(newPassword);
    await page.getByTestId("change-password-confirm").fill(newPassword);
    await page.getByTestId("change-password-save").click();
    const wrongCurrent = page.getByTestId("change-password-error");
    await expect(wrongCurrent).toBeVisible();
    await expect(wrongCurrent).toHaveText("Wrong current password.");
    await shot(page, "auth_change_password_errors.png");

    await page.getByTestId("change-password-current").fill(oldPassword);
    await page.getByTestId("change-password-new").fill(newPassword);
    await page.getByTestId("change-password-confirm").fill(newPassword);
    await page.getByTestId("change-password-save").click();
    await expect(page.getByTestId("change-password-success")).toHaveText(
      "Password changed.",
    );
    await expect(page.getByTestId("change-password-error")).toHaveCount(0);
    await shot(page, "auth_change_password_success.png");

    await page.getByTestId("password-back").click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByTestId("settings-sign-out").click();
    await expect(page).toHaveURL(/\/sign-in/);

    await submitSignIn(page, email, oldPassword);
    await expectSignInError(page);
    await expect(page.getByTestId("sign-in-error")).toHaveText(
      "Wrong password for this email.",
    );
    await shot(page, "auth_change_password_old_rejected.png");

    await submitSignIn(page, email, newPassword);
    await expectAuthenticatedChat(page);
    await shot(page, "auth_change_password_new_signin.png");
    await context.close();
  });
});

test("sign-in never puts credentials in the URL", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await submitSignIn(page, ALLOWED_EMAIL, WRONG_PASSWORD);
  await expectSignInError(page);
  expect(page.url()).not.toContain("password");
  expect(page.url()).not.toContain(encodeURIComponent(ALLOWED_EMAIL));
});
