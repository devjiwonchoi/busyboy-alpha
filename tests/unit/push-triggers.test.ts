import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { POST as subscribe } from "@/app/api/notifications/subscribe/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { emitPrEvent, emitTaskNeedsYou } from "@/lib/notifications/emit";
import { sendPushToUser } from "@/lib/notifications/push";
import { shouldNotifyTaskState, taskPushDedupeKey } from "@/lib/notifications/triggers";
import {
  isPushConfigured,
  pushNotConfiguredResponse,
} from "@/lib/notifications/vapid";
import { authedRequest } from "../helpers";

import { startPushReceiver } from "../push-receiver";

describe("push trigger rules", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("notifies Needs you and ready for review, and stays quiet for in-progress recovery", () => {
    expect(shouldNotifyTaskState("needs_you")).toBe(true);
    expect(shouldNotifyTaskState("ready_for_review")).toBe(true);
    expect(shouldNotifyTaskState("in_progress")).toBe(false);
    expect(shouldNotifyTaskState("recovering")).toBe(false);
    expect(shouldNotifyTaskState("fix_ci")).toBe(false);
    expect(shouldNotifyTaskState("todo")).toBe(false);
    expect(taskPushDedupeKey("task-1", "needs_you")).toBe("needs_you:task:task-1");
    expect(taskPushDedupeKey("task-1", "ready_for_review")).toBe(
      "ready_for_review:task:task-1",
    );
  });

  it("does not send a Needs you push while the task is still in progress", async () => {
    const receiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Keep working",
        endState: "The work is done",
        steps: ["work"],
        status: "in_progress",
      });
      const skipped = await emitTaskNeedsYou({
        userId: "tester",
        taskId: task.id,
        detail: "still running",
      });
      expect(skipped).toBeNull();
      expect(receiver.received).toHaveLength(0);
    } finally {
      await receiver.close();
    }
  });

  it("sends one Needs you push per task state and uses the recovery reason as the body", async () => {
    const receiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Ship the patch",
        endState: "CI is green",
        steps: ["patch"],
        status: "needs_you",
      });
      const first = await emitTaskNeedsYou({
        userId: "tester",
        taskId: task.id,
        refNumber: task.refNumber,
        title: "Needs you",
        detail: "CI is failing after 2 fix attempts.",
      });
      const second = await emitTaskNeedsYou({
        userId: "tester",
        taskId: task.id,
        refNumber: task.refNumber,
        title: "Needs you",
        detail: "CI is failing after 2 fix attempts.",
      });
      expect(first?.delivered).toBe(true);
      expect(second?.delivered).toBe(false);
      expect(receiver.received).toHaveLength(1);
      expect(receiver.received[0]?.payload.title).toBe("Ship the patch");
      expect(receiver.received[0]?.payload.body).toBe(
        "CI is failing after 2 fix attempts.",
      );
      expect(receiver.received[0]?.payload.tag).toBe(`${task.id}:needs_you`);
      expect(receiver.received[0]?.payload.badge).toBe(1);
      expect(String(receiver.received[0]?.payload.url)).toMatch(/^\/tasks\//);
    } finally {
      await receiver.close();
    }
  });

  it("uses Reconnect GitHub as the lock-screen title when GitHub access is missing", async () => {
    const receiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Send daily task summary",
        endState: "The summary is sent",
        steps: ["summarize"],
        status: "needs_you",
      });
      await db.updateTask(task.id, {
        loopError:
          "GitHub write access is missing, so the pull request loop could not start.",
      });
      const sent = await emitTaskNeedsYou({
        userId: "tester",
        taskId: task.id,
        refNumber: task.refNumber,
        title: "Reconnect GitHub",
        detail: "Send daily task summary is blocked. Tap to fix.",
      });
      expect(sent?.delivered).toBe(true);
      expect(receiver.received[0]?.payload.title).toBe("Reconnect GitHub");
      expect(receiver.received[0]?.payload.body).toBe(
        "Send daily task summary is blocked. Tap to fix.",
      );
      expect(String(receiver.received[0]?.payload.url)).toBe(
        `/tasks/${task.refNumber}`,
      );
    } finally {
      await receiver.close();
    }
  });

  it("uses the needs-you action label on the lock screen after recovery", async () => {
    const receiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Daily task summary",
        endState: "The summary is sent",
        steps: ["summarize"],
        status: "needs_you",
      });
      await db.updateTask(task.id, {
        needsYouAction: {
          label: "Reconnect GitHub",
          kind: "reconnect_github",
          payload: { href: "/settings" },
          reason: "GitHub rejected the current credentials.",
          attempts: [],
        },
      });
      const sent = await emitTaskNeedsYou({
        userId: "tester",
        taskId: task.id,
        refNumber: task.refNumber,
        detail: "GitHub rejected the current credentials.",
      });
      expect(sent?.delivered).toBe(true);
      expect(receiver.received[0]?.payload.title).toBe("Reconnect GitHub");
      expect(receiver.received[0]?.payload.body).toBe(
        "Daily task summary is blocked. Tap to fix.",
      );
    } finally {
      await receiver.close();
    }
  });

  it("sends one PR-ready push per task state", async () => {
    const receiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Open the pull request",
        endState: "The PR is ready",
        steps: ["pr"],
        status: "ready_for_review",
      });
      const first = await emitPrEvent({
        userId: "tester",
        type: "pr_ready",
        taskId: task.id,
        refNumber: task.refNumber,
        detail: task.intention,
      });
      const second = await emitPrEvent({
        userId: "tester",
        type: "pr_ready",
        taskId: task.id,
        refNumber: task.refNumber,
        detail: task.intention,
      });
      expect(first?.delivered).toBe(true);
      expect(second?.delivered).toBe(false);
      expect(receiver.received).toHaveLength(1);
      expect(receiver.received[0]?.payload.tag).toBe(`${task.id}:pr_ready`);
      expect(receiver.received[0]?.payload.eventType).toBe("pr_ready");
      expect(receiver.received[0]?.payload.title).toBe("PR ready for review");
      expect(receiver.received[0]?.payload.body).toBe("Open the pull request");
      expect(String(receiver.received[0]?.payload.url)).toMatch(/^\/tasks\//);
    } finally {
      await receiver.close();
    }
  });

  it("records last success and prunes subscriptions on 410", async () => {
    const okReceiver = await startPushReceiver();
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: okReceiver.endpoint,
            keys: okReceiver.subscription.keys,
          }),
        }),
      );
      const sent = await sendPushToUser("tester", {
        title: "BusyBoy",
        body: "Test notification delivered.",
        url: "/",
        eventType: "test",
      });
      expect(sent.sent).toBe(1);
      const stored = await createScopedDb("tester").listPushSubscriptions();
      expect(stored[0]?.lastSuccessAt).toBeTruthy();
      expect(stored[0]?.failureCount).toBe(0);
      await createScopedDb("tester").deletePushSubscription(okReceiver.endpoint);
    } finally {
      await okReceiver.close();
    }

    const gone = await startPushReceiver(undefined, { statusCode: 410 });
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: gone.endpoint,
            keys: gone.subscription.keys,
          }),
        }),
      );
      const pruned = await sendPushToUser("tester", {
        title: "BusyBoy",
        body: "Test notification delivered.",
        url: "/",
        eventType: "test",
      });
      expect(pruned.removed).toBe(1);
      expect(await createScopedDb("tester").listPushSubscriptions()).toHaveLength(0);
    } finally {
      await gone.close();
    }
  });

  it("increments failure count when the push service returns 500", async () => {
    const failing = await startPushReceiver(undefined, { statusCode: 500 });
    try {
      await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: failing.endpoint,
            keys: failing.subscription.keys,
          }),
        }),
      );
      const result = await sendPushToUser("tester", {
        title: "BusyBoy",
        body: "Test notification delivered.",
        url: "/",
        eventType: "test",
      });
      expect(result.sent).toBe(0);
      const stored = await createScopedDb("tester").listPushSubscriptions();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.failureCount).toBe(1);
    } finally {
      await failing.close();
    }
  });

  it("fails loudly in production when VAPID keys are missing", async () => {
    const previousEnv = process.env.VERCEL_ENV;
    const previousPublic = process.env.VAPID_PUBLIC_KEY;
    const previousPrivate = process.env.VAPID_PRIVATE_KEY;
    const previousSubject = process.env.VAPID_SUBJECT;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.env.VERCEL_ENV = "production";
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    try {
      expect(isPushConfigured()).toBe(false);
      const response = pushNotConfiguredResponse();
      expect(response.status).toBe(503);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("Web Push is not configured");
      expect(error).toHaveBeenCalled();
      expect(String(error.mock.calls[0]?.[0])).toMatch(/VAPID_PUBLIC_KEY/);
    } finally {
      process.env.VERCEL_ENV = previousEnv;
      process.env.VAPID_PUBLIC_KEY = previousPublic;
      process.env.VAPID_PRIVATE_KEY = previousPrivate;
      process.env.VAPID_SUBJECT = previousSubject;
    }
  });
});
