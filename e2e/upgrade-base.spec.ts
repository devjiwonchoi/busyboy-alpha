import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";
const ALLOWED_EMAIL = "tester@example.com";
const PASSWORD = "correct-horse-battery";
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

test.describe.configure({ mode: "serial" });

test.describe("upgrade from PR base database 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("returns 401 for a wrong password after booting on the base database", async ({
    request,
  }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const response = await request.post("/api/auth/sign-in/email", {
      data: {
        email: ALLOWED_EMAIL,
        password: WRONG_PASSWORD,
      },
    });
    expect(response.status()).toBe(401);
    expect(response.status()).not.toBe(500);
  });

  test("signs in and loads a DB-backed page that still has the base rows", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await submitSignIn(page, ALLOWED_EMAIL, PASSWORD);
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByLabel("Message")).toBeVisible();
    await expect(page.getByText("hello from the base database")).toBeVisible();
    await shot(page, "upgrade_from_base_signin_chat.png");

    const tasks = await page.request.get("/api/tasks");
    expect(tasks.status()).toBe(200);
    const body = (await tasks.json()) as {
      tasks: Array<{ intention?: string }>;
      error?: string;
    };
    expect(body.error).toBeUndefined();
    expect(body.tasks.some((task) => task.intention === "Keep the base task")).toBe(
      true,
    );

    const projects = await page.request.get("/api/projects");
    expect(projects.status()).toBe(200);

    const messages = await page.request.get("/api/messages");
    expect(messages.status()).toBe(200);
    const messageBody = (await messages.json()) as {
      messages: Array<{ content?: string }>;
    };
    expect(
      messageBody.messages.some(
        (message) => message.content === "hello from the base database",
      ),
    ).toBe(true);
    await shot(page, "upgrade_from_base_preserved_rows.png");
  });
});
