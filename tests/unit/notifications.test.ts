import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getNotifications } from "@/app/api/notifications/route";
import {
  DELETE as unsubscribe,
  POST as subscribe,
} from "@/app/api/notifications/subscribe/route";
import { POST as sendTest } from "@/app/api/notifications/test/route";
import { PATCH as patchReminder } from "@/app/api/notifications/reminder/route";
import { GET as reminderCron } from "@/app/api/cron/notify-reminders/route";
import { POST as confirmTask } from "@/app/api/tasks/[id]/confirm/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { emitUserEvent } from "@/lib/notifications/emit";
import { sendPushToUser } from "@/lib/notifications/push";
import { processDueReminders } from "@/lib/notifications/reminders";
import { validatePushEndpoint } from "@/lib/notifications/endpoint";
import {
  applyProjectPlanConfirmation,
  insertProjectPlanCard,
} from "@/lib/projects";
import { authedRequest } from "../helpers";
import { startPushReceiver } from "../push-receiver";

describe("notifications", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("reports Notifications not configured when VAPID keys are missing", async () => {
    const previousPublic = process.env.VAPID_PUBLIC_KEY;
    const previousPrivate = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    const response = await getNotifications(
      authedRequest("http://localhost/api/notifications"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { configured: boolean; error: string | null };
    expect(body.configured).toBe(false);
    expect(body.error).toBe("Notifications not configured");
    process.env.VAPID_PUBLIC_KEY = previousPublic;
    process.env.VAPID_PRIVATE_KEY = previousPrivate;
  });

  it("rejects SSRF push endpoints", () => {
    expect(validatePushEndpoint("https://example.com/push")).toBeTruthy();
    expect(validatePushEndpoint("http://169.254.169.254/latest")).toBeTruthy();
    expect(validatePushEndpoint("http://127.0.0.1:9999/push")).toBeTruthy();
    expect(
      validatePushEndpoint("https://fcm.googleapis.com/fcm/send/abc"),
    ).toBeNull();
    expect(
      validatePushEndpoint("https://jmt17.google.com/fcm/send/abc"),
    ).toBeNull();
    expect(validatePushEndpoint("https://jmt17.google.com/maps")).toBeTruthy();
    expect(validatePushEndpoint("https://127.0.0.1:9999/push")).toBeNull();

    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    expect(validatePushEndpoint("https://127.0.0.1:9999/push")).toBeTruthy();
    process.env.VERCEL_ENV = previous;
  });

  it("stores subscriptions per user and never returns another user's endpoint", async () => {
    const receiver = await startPushReceiver();
    try {
      const alice = await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          userId: "alice",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      expect(alice.status).toBe(200);
      expect(await createScopedDb("bob").listPushSubscriptions()).toHaveLength(0);
      expect(await createScopedDb("alice").listPushSubscriptions()).toHaveLength(1);
    } finally {
      await receiver.close();
    }
  });

  it("moves a shared browser endpoint to the account that just subscribed", async () => {
    const receiver = await startPushReceiver();
    try {
      const aliceSaved = await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          userId: "alice",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      expect(aliceSaved.status).toBe(200);

      const bobSaved = await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          userId: "bob",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      expect(bobSaved.status).toBe(200);
      expect(await createScopedDb("alice").listPushSubscriptions()).toHaveLength(0);
      expect(await createScopedDb("bob").listPushSubscriptions()).toHaveLength(1);

      const aliceSend = await sendPushToUser("alice", {
        title: "Needs You",
        body: "Alice private task",
        url: "/tasks/alice",
        eventType: "needs_you",
      });
      expect(aliceSend.sent).toBe(0);
      expect(receiver.received).toHaveLength(0);

      const bobSend = await sendPushToUser("bob", {
        title: "Needs You",
        body: "Bob private task",
        url: "/tasks/bob",
        eventType: "needs_you",
      });
      expect(bobSend.sent).toBe(1);
      expect(receiver.received).toHaveLength(1);
      expect(receiver.received[0]?.payload.userId).toBe("bob");
      expect(receiver.received[0]?.payload.body).toBe("Bob private task");
    } finally {
      await receiver.close();
    }
  });

  it("removes the browser binding on sign-out unsubscribe", async () => {
    const receiver = await startPushReceiver();
    try {
      const saved = await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          userId: "alice",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      expect(saved.status).toBe(200);
      expect(await createScopedDb("alice").listPushSubscriptions()).toHaveLength(1);

      const removed = await unsubscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "DELETE",
          userId: "alice",
          body: JSON.stringify({ endpoint: receiver.endpoint }),
        }),
      );
      expect(removed.status).toBe(200);
      expect(await createScopedDb("alice").listPushSubscriptions()).toHaveLength(0);

      const afterSignOut = await sendPushToUser("alice", {
        title: "Needs You",
        body: "Alice private task",
        url: "/tasks/alice",
        eventType: "needs_you",
      });
      expect(afterSignOut.sent).toBe(0);
      expect(receiver.received).toHaveLength(0);
    } finally {
      await receiver.close();
    }
  });

  it("delivers an event payload to the subscribed push endpoint", async () => {
    const receiver = await startPushReceiver();
    try {
      const saved = await subscribe(
        authedRequest("http://localhost/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: receiver.endpoint,
            keys: receiver.subscription.keys,
          }),
        }),
      );
      expect(saved.status).toBe(200);

      const db = createScopedDb("tester");
      const message = await db.insertMessage({
        role: "user",
        kind: "user",
        content:
          "Merge https://github.com/devjiwonchoi/busyboy-alpha/pull/22 into main",
      });
      await runMainRouter("tester", message.id);

      const started = Date.now();
      while (receiver.received.length === 0 && Date.now() - started < 10_000) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(receiver.received.length).toBeGreaterThan(0);
      const payload = receiver.received[0]!.payload;
      expect(payload.title).toBe("Needs you");
      expect(String(payload.body).length).toBeGreaterThan(0);
      expect(String(payload.url)).toMatch(/card=|\/tasks\//);
      expect(payload.eventType).toBe("needs_you");
      expect(payload.userId).toBe("tester");
    } finally {
      await receiver.close();
    }
  });

  it("sends a test notification payload", async () => {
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
      const response = await sendTest(
        authedRequest("http://localhost/api/notifications/test", { method: "POST" }),
      );
      expect(response.status).toBe(200);
      expect(receiver.received[0]?.payload.body).toBe("Test notification delivered.");
    } finally {
      await receiver.close();
    }
  });

  it("re-pings a Needs You item once and cancels after the user answers", async () => {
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
      const reminder = await patchReminder(
        authedRequest("http://localhost/api/notifications/reminder", {
          method: "PATCH",
          body: JSON.stringify({ reminderMinutes: 0 }),
        }),
      );
      expect(reminder.status).toBe(200);

      const db = createScopedDb("tester");
      const task = await db.insertTask({
        intention: "Wait for approval",
        endState: "The plan is approved",
        steps: ["approve"],
        status: "needs_you",
      });
      await emitUserEvent("tester", {
        type: "needs_you",
        taskId: task.id,
        refNumber: task.refNumber,
        skipChatCard: true,
        dedupeKey: `needs_you:task:${task.id}:test`,
      });

      const first = await processDueReminders(new Date(Date.now() + 1000));
      expect(first.sent).toBe(1);
      const second = await processDueReminders(new Date(Date.now() + 2000));
      expect(second.sent).toBe(0);

      const confirm = await confirmTask(
        authedRequest(`http://localhost/api/tasks/${task.id}/confirm`, {
          method: "POST",
          body: JSON.stringify({ action: "hold" }),
        }),
        { params: Promise.resolve({ id: task.id }) },
      );
      expect(confirm.status).toBe(200);
      expect(
        receiver.received.some((row) => row.payload.eventType === "reminder"),
      ).toBe(true);

      const afterAnswer = await reminderCron(
        new Request("http://localhost/api/cron/notify-reminders", {
          headers: { authorization: "Bearer test-cron-secret" },
        }),
      );
      expect(afterAnswer.status).toBe(200);
      const body = (await afterAnswer.json()) as { sent: number };
      expect(body.sent).toBe(0);
    } finally {
      await receiver.close();
    }
  });

  it("notifies a project plan Needs You card, re-pings once, and cancels on hold", async () => {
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
      const reminder = await patchReminder(
        authedRequest("http://localhost/api/notifications/reminder", {
          method: "PATCH",
          body: JSON.stringify({ reminderMinutes: 0 }),
        }),
      );
      expect(reminder.status).toBe(200);

      const db = createScopedDb("tester");
      const project = await db.insertProject({
        name: "RoadmapAlpha",
        status: "planning",
        goal: "Ship the first slice",
      });
      const plan = await db.insertProjectPlan({
        projectId: project.id,
        goal: "Ship the first slice",
        completionCriterion: "The first slice is live",
        milestones: [
          {
            title: "Connect services",
            completionCriterion: "Services are connected",
            tasks: [
              {
                key: "connect",
                intention: "Connect services",
                endState: "Services are connected",
                steps: ["connect"],
              },
            ],
          },
        ],
      });
      await insertProjectPlanCard("tester", {
        projectId: project.id,
        planId: plan.id,
        name: project.name,
        goal: plan.goal,
        completionCriterion: plan.completionCriterion,
        milestones: plan.milestones,
      });

      const started = Date.now();
      while (receiver.received.length === 0 && Date.now() - started < 10_000) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(receiver.received.length).toBeGreaterThan(0);
      const payload = receiver.received[0]!.payload;
      expect(payload.title).toBe("Needs you");
      expect(String(payload.body)).toMatch(/Approve or edit the RoadmapAlpha roadmap/);
      expect(String(payload.url)).toMatch(/card=/);

      const first = await processDueReminders(new Date(Date.now() + 1000));
      expect(first.sent).toBe(1);
      const second = await processDueReminders(new Date(Date.now() + 2000));
      expect(second.sent).toBe(0);

      await applyProjectPlanConfirmation("tester", plan.id, "hold");
      const afterHold = await processDueReminders(new Date(Date.now() + 3000));
      expect(afterHold.sent).toBe(0);
    } finally {
      await receiver.close();
    }
  });
});
