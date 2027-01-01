import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { expect, test } from "./fixtures";
import { startPushReceiver } from "../tests/push-receiver";

const testApiHeaders = {
  "Cache-Control": "no-cache",
  "Content-Type": "application/json",
};

test.describe("proactive notifications", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("creates a subscription and sends a test push through the mocked push service", async ({
    page,
    e2eUser,
  }) => {
    const receiver = await startPushReceiver();
    try {
      await page.goto("/");
      const subscribed = await page.request.post("/api/notifications/subscribe", {
        headers: {
          ...e2eUser.headers,
          "Content-Type": "application/json",
        },
        data: {
          endpoint: receiver.endpoint,
          keys: receiver.subscription.keys,
        },
      });
      expect(subscribed.ok()).toBe(true);

      const sent = await page.request.post("/api/notifications/test", {
        headers: e2eUser.headers,
      });
      expect(sent.ok()).toBe(true);
      await expect
        .poll(() => receiver.received.length, { timeout: 10_000 })
        .toBeGreaterThan(0);
      expect(receiver.received[0]?.payload.body).toBe("Test notification delivered.");
      expect(receiver.received[0]?.payload.userId).toBe(e2eUser.id);
      expect(receiver.received[0]?.payload.tag).toBe(`${e2eUser.id}:test`);
    } finally {
      await page.request.delete("/api/notifications/subscribe", {
        headers: {
          ...e2eUser.headers,
          "Content-Type": "application/json",
        },
        data: { endpoint: receiver.endpoint },
      });
      await receiver.close();
    }
  });

  test("settings shows the notifications toggle and helper copy", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByTestId("settings-notifications")).toBeVisible();
    await expect(page.getByTestId("settings-notifications-toggle")).toBeVisible();
    await expect(page.getByTestId("settings-notifications-helper")).toHaveText(
      "Get notified when BusyBoy needs you or a PR is ready.",
    );
    await expect(page.getByTestId("settings-notifications-toggle")).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  test("turning notifications on subscribes this device and can send a test", async ({
    e2eUser,
    baseURL,
  }) => {
    const origin = baseURL ?? "http://127.0.0.1:3000";
    const userDataDir = await mkdtemp(path.join(tmpdir(), "busyboy-push-"));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: "chromium",
      headless: true,
      permissions: ["notifications"],
      viewport: { width: 390, height: 844 },
      baseURL: origin,
    });
    try {
      await context.addCookies([
        {
          name: "busyboy_test_user",
          value: e2eUser.id,
          url: origin,
        },
      ]);
      await context.setExtraHTTPHeaders({
        "x-test-user-id": e2eUser.id,
        "x-test-user-email": e2eUser.email,
      });
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto("/settings");
      await page.getByTestId("settings-notifications-toggle").click();
      const error = page.getByTestId("settings-notifications-error");
      await expect(page.getByTestId("settings-notifications-device")).toBeVisible({
        timeout: 20_000,
      });
      await expect(error).toHaveCount(0);
      await expect(page.getByTestId("settings-notifications-device")).toContainText(
        "This device",
      );
      await expect(page.getByTestId("settings-notifications-test")).toBeVisible();
      await expect(page.getByTestId("settings-notifications-toggle")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.getByTestId("settings-notifications-test").click();
      await expect(error).toHaveCount(0);
    } finally {
      await context.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  });

  test("denied notification permission shows the re-enable hint", async ({
    page,
    context,
  }) => {
    await context.clearPermissions();
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => "denied",
      });
      Notification.requestPermission = async () => "denied";
    });
    await page.goto("/settings");
    await expect(page.getByTestId("settings-notifications-denied")).toHaveText(
      "Re-enable notifications in your browser settings.",
    );
    await expect(page.getByTestId("settings-notifications-toggle")).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  test("subscribe, emit a Needs You event, deliver the push payload, re-ping once, and cancel on answer", async ({
    page,
    e2eUser,
  }) => {
    const receiver = await startPushReceiver();
    try {
      await page.goto("/");
      const subscribed = await page.request.post("/api/notifications/subscribe", {
        headers: testApiHeaders,
        data: {
          endpoint: receiver.endpoint,
          keys: receiver.subscription.keys,
        },
      });
      expect(subscribed.ok()).toBe(true);

      const reminder = await page.request.patch("/api/notifications/reminder", {
        headers: testApiHeaders,
        data: { reminderMinutes: 0 },
      });
      expect(reminder.ok()).toBe(true);

      await page.getByLabel("Message").fill(
        `Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main ${Date.now()}`,
      );
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByTestId("connector-confirmation-card").last()).toBeVisible({
        timeout: 45_000,
      });

      await expect
        .poll(() => receiver.received.length, { timeout: 20_000 })
        .toBeGreaterThan(0);
      const first = receiver.received[0]!.payload;
      expect(first.title).toBe("Needs you");
      expect(String(first.body).length).toBeGreaterThan(0);
      expect(String(first.url)).toMatch(/card=|\/tasks\//);
      expect(first.userId).toBe(e2eUser.id);

      const listed = await page.request.get("/api/messages", { headers: testApiHeaders });
      const messages = (await listed.json()) as {
        messages: Array<{ id: string; payload?: { irreversibleAction?: string; decision?: string } }>;
      };
      const waiting = messages.messages.find(
        (row) => row.payload?.irreversibleAction === "merge_to_main" && !row.payload?.decision,
      );
      expect(waiting).toBeTruthy();

      const beforeReminder = receiver.received.length;
      const cron = await page.request.post("/api/cron/notify-reminders", {
        headers: { authorization: "Bearer test-cron-secret" },
      });
      expect(cron.ok()).toBe(true);
      const cronBody = (await cron.json()) as { sent: number };
      expect(cronBody.sent).toBeGreaterThanOrEqual(1);
      await expect
        .poll(() => receiver.received.length, { timeout: 10_000 })
        .toBeGreaterThan(beforeReminder);
      expect(
        receiver.received.some((row) => row.payload.eventType === "reminder"),
      ).toBe(true);
      const remindersAfterFirst = receiver.received.filter(
        (row) => row.payload.eventType === "reminder",
      ).length;

      const cronAgain = await page.request.post("/api/cron/notify-reminders", {
        headers: { authorization: "Bearer test-cron-secret" },
      });
      expect(cronAgain.ok()).toBe(true);
      expect(
        receiver.received.filter((row) => row.payload.eventType === "reminder"),
      ).toHaveLength(remindersAfterFirst);

      const held = await page.request.post(`/api/irreversible/${waiting!.id}/confirm`, {
        headers: testApiHeaders,
        data: { action: "hold" },
      });
      expect(held.ok()).toBe(true);

      const afterHold = await page.request.post("/api/cron/notify-reminders", {
        headers: { authorization: "Bearer test-cron-secret" },
      });
      expect(afterHold.ok()).toBe(true);
      expect(
        receiver.received.filter((row) => row.payload.eventType === "reminder"),
      ).toHaveLength(remindersAfterFirst);

      await page.request.delete("/api/notifications/subscribe", {
        headers: testApiHeaders,
        data: { endpoint: receiver.endpoint },
      });
    } finally {
      await receiver.close();
    }
  });

  test("account switch rebinds the shared endpoint and sign-out removes the binding", async ({
    page,
  }) => {
    const receiver = await startPushReceiver();
    const aliceHeaders = {
      "x-test-user-id": "alice",
      "Content-Type": "application/json",
    };
    const bobHeaders = {
      "x-test-user-id": "bob",
      "Content-Type": "application/json",
    };
    try {
      await page.goto("/settings");
      const aliceSaved = await page.request.post("/api/notifications/subscribe", {
        headers: aliceHeaders,
        data: {
          endpoint: receiver.endpoint,
          keys: receiver.subscription.keys,
        },
      });
      expect(aliceSaved.ok()).toBe(true);

      const bobSaved = await page.request.post("/api/notifications/subscribe", {
        headers: bobHeaders,
        data: {
          endpoint: receiver.endpoint,
          keys: receiver.subscription.keys,
        },
      });
      expect(bobSaved.ok()).toBe(true);

      const aliceAfterSwitch = await page.request.post("/api/notifications/test", {
        headers: aliceHeaders,
      });
      expect(aliceAfterSwitch.status()).toBe(400);
      expect(receiver.received).toHaveLength(0);

      const bobTest = await page.request.post("/api/notifications/test", {
        headers: bobHeaders,
      });
      expect(bobTest.ok()).toBe(true);
      await expect
        .poll(() => receiver.received.length, { timeout: 10_000 })
        .toBeGreaterThan(0);
      expect(receiver.received[0]?.payload.userId).toBe("bob");

      await expect(page.getByTestId("settings-sign-out")).toBeVisible();
      const testerSaved = await page.request.post("/api/notifications/subscribe", {
        headers: testApiHeaders,
        data: {
          endpoint: receiver.endpoint,
          keys: receiver.subscription.keys,
        },
      });
      expect(testerSaved.ok()).toBe(true);
      await page.evaluate((endpoint) => {
        window.localStorage.setItem("busyboy.push.endpoint", endpoint);
      }, receiver.endpoint);

      await page.getByTestId("settings-sign-out").click();
      await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 });

      const afterSignOut = await page.request.get("/api/notifications", {
        headers: testApiHeaders,
      });
      expect(afterSignOut.ok()).toBe(true);
      expect(((await afterSignOut.json()) as { subscribed: boolean }).subscribed).toBe(
        false,
      );

      const before = receiver.received.length;
      const testerTest = await page.request.post("/api/notifications/test", {
        headers: testApiHeaders,
      });
      expect(testerTest.status()).toBe(400);
      expect(receiver.received).toHaveLength(before);
    } finally {
      await page.request.delete("/api/notifications/subscribe", {
        headers: aliceHeaders,
        data: { endpoint: receiver.endpoint },
      });
      await page.request.delete("/api/notifications/subscribe", {
        headers: bobHeaders,
        data: { endpoint: receiver.endpoint },
      });
      await page.request.delete("/api/notifications/subscribe", {
        headers: testApiHeaders,
        data: { endpoint: receiver.endpoint },
      });
      await receiver.close();
    }
  });
});

test.describe("iPhone Safari notifications", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  });

  test("toggle opens the install sheet instead of asking for permission", async ({
    page,
  }) => {
    await page.goto("/settings");
    await page.getByTestId("settings-notifications-toggle").click();
    await expect(page.getByTestId("settings-notifications-install")).toBeVisible();
    await expect(page.getByText("Install BusyBoy on iPhone")).toBeVisible();
    await expect(page.getByText("On iPhone, notifications work in the installed app.")).toBeVisible();
    await expect(page.getByText("Tap Share in Safari")).toBeVisible();
    await expect(page.getByText("Choose Add to Home Screen")).toBeVisible();
    await expect(page.getByText("Open BusyBoy from your Home Screen")).toBeVisible();
    await expect(page.getByText("Turn on Notifications")).toBeVisible();
    await page.getByTestId("settings-notifications-install-got-it").click();
    await expect(page.getByTestId("settings-notifications-install")).toHaveCount(0);
    await expect(page.getByTestId("settings-notifications-toggle")).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  test("denied permission shows the iOS re-enable hint", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => "denied",
      });
    });
    await page.goto("/settings");
    await expect(page.getByTestId("settings-notifications-denied")).toHaveText(
      "Re-enable in iOS Settings → Notifications → BusyBoy.",
    );
  });
});
