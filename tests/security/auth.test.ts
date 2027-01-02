import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getEvents } from "@/app/api/events/route";
import { GET as getMessages, POST as postMessages } from "@/app/api/messages/route";
import { GET as getTasks } from "@/app/api/tasks/route";
import { POST as confirmTask } from "@/app/api/tasks/[id]/confirm/route";
import { POST as postNeedsYouAction } from "@/app/api/tasks/[id]/needs-you-action/route";
import { POST as retryTask } from "@/app/api/tasks/[id]/retry/route";
import { DELETE as deleteTask, GET as getTask, PATCH as patchTask } from "@/app/api/tasks/[id]/route";
import { POST as cancelTask } from "@/app/api/tasks/[id]/cancel/route";
import { POST as skipActionCard } from "@/app/api/action-cards/skip/route";
import { POST as undoActionCard } from "@/app/api/action-cards/undo/route";
import { GET as getTaskCheck } from "@/app/api/tasks/[id]/checks/[checkId]/route";
import { POST as approveTaskCheck } from "@/app/api/tasks/[id]/checks/[checkId]/approve/route";
import { POST as editTaskCheck } from "@/app/api/tasks/[id]/checks/[checkId]/edit/route";
import { POST as retryTaskCheck } from "@/app/api/tasks/[id]/checks/[checkId]/retry/route";
import { GET as getTaskStep } from "@/app/api/tasks/[id]/steps/[stepId]/route";
import { POST as seedDetailFixture } from "@/app/api/tasks/test-detail-fixture/route";
import { POST as seedVisualFixture } from "@/app/api/tasks/test-visual-fixture/route";
import { POST as seedGroupingFixture } from "@/app/api/tasks/test-grouping-fixture/route";
import { GET as getSession } from "@/app/api/session/route";
import { GET as getUsage } from "@/app/api/usage/route";
import { GET as getModels } from "@/app/api/models/route";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/settings/route";
import { GET as getCapabilities } from "@/app/api/capabilities/route";
import { GET as getGithubStatus } from "@/app/api/github/status/route";
import { POST as postAttachment } from "@/app/api/attachments/route";
import { GET as getAttachment } from "@/app/api/attachments/[id]/route";
import { GET as getGithubRepos } from "@/app/api/github/repos/route";
import { GET as getMemories } from "@/app/api/memories/route";
import { POST as postGithubWebhook } from "@/app/api/github/webhook/route";
import { GET as getGithubInstall } from "@/app/api/github/install/route";
import { GET as getGithubCallback } from "@/app/api/github/callback/route";
import { GET as getConnectors } from "@/app/api/connectors/route";
import { GET as connectConnector } from "@/app/api/connectors/[id]/connect/route";
import { GET as connectorCallback } from "@/app/api/connectors/[id]/callback/route";
import { DELETE as deleteConnector } from "@/app/api/connectors/[id]/route";
import { POST as confirmConnectorAction } from "@/app/api/connectors/actions/[id]/confirm/route";
import { POST as seedConnector } from "@/app/api/connectors/test-seed/route";
import { POST as seedLegacyFixture } from "@/app/api/tasks/test-legacy-fixture/route";
import { POST as seedRecoveryFixture } from "@/app/api/tasks/test-recovery-fixture/route";
import { DELETE as deleteGithubInstallation } from "@/app/api/github/installations/[installationId]/route";
import { GET as cleanupCron } from "@/app/api/cron/cleanup-temp-memory/route";
import { GET as compactCron } from "@/app/api/cron/compact-main/route";
import { GET as notifyCron } from "@/app/api/cron/notify-reminders/route";
import { GET as watchStalledCron } from "@/app/api/cron/watch-stalled-tasks/route";
import { GET as getNotifications } from "@/app/api/notifications/route";
import {
  DELETE as deletePushSubscription,
  POST as postPushSubscription,
} from "@/app/api/notifications/subscribe/route";
import { POST as postTestNotification } from "@/app/api/notifications/test/route";
import { PATCH as patchReminder } from "@/app/api/notifications/reminder/route";
import { resetDbForTests } from "@/lib/db/client";
import { isTestAuthEnabled } from "@/lib/env";
import { authedRequest } from "../helpers";

describe("unauthenticated API and SSE routes", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  const routes: Array<[string, (request: Request) => Promise<Response>]> = [
    ["GET /api/messages", (request) => getMessages(request)],
    ["POST /api/messages", (request) => postMessages(request)],
    ["GET /api/events", (request) => getEvents(request)],
    ["GET /api/tasks", (request) => getTasks(request)],
    ["GET /api/session", (request) => getSession(request)],
    ["GET /api/usage", (request) => getUsage(request)],
    ["GET /api/models", (request) => getModels(request)],
    ["GET /api/settings", (request) => getSettings(request)],
    ["GET /api/capabilities", (request) => getCapabilities(request)],
    ["GET /api/github/status", (request) => getGithubStatus(request)],
    ["GET /api/github/repos", (request) => getGithubRepos(request)],
    ["GET /api/memories", (request) => getMemories(request)],
    ["POST /api/attachments", (request) => postAttachment(request)],
    ["GET /api/github/install", (request) => getGithubInstall(request)],
    ["GET /api/github/callback", (request) => getGithubCallback(request)],
    ["GET /api/connectors", (request) => getConnectors(request)],
    ["GET /api/notifications", (request) => getNotifications(request)],
  ];

  for (const [name, handler] of routes) {
    it(`returns 401 for ${name}`, async () => {
      const response = await handler(new Request(`http://localhost${name.split(" ")[1]}`));
      expect(response.status).toBe(401);
    });
  }

  it("returns 401 for PATCH /api/settings", async () => {
    const response = await patchSettings(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ mainModel: "openai/gpt-5.4" }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 401 for confirm", async () => {
    const response = await confirmTask(new Request("http://localhost/api/tasks/abc/confirm", { method: "POST" }), {
      params: Promise.resolve({ id: "abc" }),
    });
    expect(response.status).toBe(401);
  });

  it("returns 401 for retry and needs-you action", async () => {
    const retry = await retryTask(
      new Request("http://localhost/api/tasks/abc/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    const action = await postNeedsYouAction(
      new Request("http://localhost/api/tasks/abc/needs-you-action", { method: "POST" }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(retry.status).toBe(401);
    expect(action.status).toBe(401);
  });

  it("rejects a cross-origin needs-you action", async () => {
    const response = await postNeedsYouAction(
      authedRequest("http://localhost/api/tasks/abc/needs-you-action", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(403);
  });

  it("returns 401 for task detail and patch", async () => {
    const getResponse = await getTask(new Request("http://localhost/api/tasks/abc"), {
      params: Promise.resolve({ id: "abc" }),
    });
    const patchResponse = await patchTask(
      new Request("http://localhost/api/tasks/abc", {
        method: "PATCH",
        body: JSON.stringify({ status: "done" }),
      }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(getResponse.status).toBe(401);
    expect(patchResponse.status).toBe(401);
  });

  it("returns 401 for cancel, delete, skip, and undo", async () => {
    const cancel = await cancelTask(
      new Request("http://localhost/api/tasks/abc/cancel", { method: "POST" }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    const deleted = await deleteTask(
      new Request("http://localhost/api/tasks/abc", { method: "DELETE" }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    const skip = await skipActionCard(
      new Request("http://localhost/api/action-cards/skip", {
        method: "POST",
        body: JSON.stringify({ taskId: "abc" }),
      }),
    );
    const undo = await undoActionCard(
      new Request("http://localhost/api/action-cards/undo", {
        method: "POST",
        body: JSON.stringify({ undoId: "abc" }),
      }),
    );
    expect(cancel.status).toBe(401);
    expect(deleted.status).toBe(401);
    expect(skip.status).toBe(401);
    expect(undo.status).toBe(401);
  });

  it("returns 401 for check and step session routes", async () => {
    const checkParams = { params: Promise.resolve({ id: "abc", checkId: "check-1" }) };
    const stepParams = { params: Promise.resolve({ id: "abc", stepId: "0" }) };
    expect(
      (
        await getTaskCheck(new Request("http://localhost/api/tasks/abc/checks/check-1"), checkParams)
      ).status,
    ).toBe(401);
    expect(
      (
        await approveTaskCheck(
          new Request("http://localhost/api/tasks/abc/checks/check-1/approve", { method: "POST" }),
          checkParams,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await editTaskCheck(
          new Request("http://localhost/api/tasks/abc/checks/check-1/edit", {
            method: "POST",
            body: JSON.stringify({ text: "Change the copy." }),
          }),
          checkParams,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await retryTaskCheck(
          new Request("http://localhost/api/tasks/abc/checks/check-1/retry", { method: "POST" }),
          checkParams,
        )
      ).status,
    ).toBe(401);
    expect(
      (await getTaskStep(new Request("http://localhost/api/tasks/abc/steps/0"), stepParams)).status,
    ).toBe(401);
    expect(
      (
        await seedDetailFixture(
          new Request("http://localhost/api/tasks/test-detail-fixture", { method: "POST" }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await seedVisualFixture(
          new Request("http://localhost/api/tasks/test-visual-fixture", { method: "POST" }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await seedGroupingFixture(
          new Request("http://localhost/api/tasks/test-grouping-fixture", { method: "POST" }),
        )
      ).status,
    ).toBe(401);
  });

  it("returns 401 for connector OAuth, disconnect, confirm, and seed", async () => {
    expect(
      (
        await connectConnector(new Request("http://localhost/api/connectors/notion/connect"), {
          params: Promise.resolve({ id: "notion" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await connectorCallback(
          new Request("http://localhost/api/connectors/notion/callback?code=abc&state=xyz"),
          { params: Promise.resolve({ id: "notion" }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await deleteConnector(new Request("http://localhost/api/connectors/notion", { method: "DELETE" }), {
          params: Promise.resolve({ id: "notion" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await confirmConnectorAction(
          new Request("http://localhost/api/connectors/actions/abc/confirm", {
            method: "POST",
            body: JSON.stringify({ action: "approve" }),
          }),
          { params: Promise.resolve({ id: "abc" }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await seedConnector(
          new Request("http://localhost/api/connectors/test-seed", {
            method: "POST",
            body: JSON.stringify({ connectorId: "slack" }),
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await seedLegacyFixture(
          new Request("http://localhost/api/tasks/test-legacy-fixture", {
            method: "POST",
            body: JSON.stringify({ projectId: "missing" }),
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await seedRecoveryFixture(
          new Request("http://localhost/api/tasks/test-recovery-fixture", {
            method: "POST",
            body: JSON.stringify({}),
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("rejects a cross-origin task confirmation", async () => {
    const response = await confirmTask(
      authedRequest("http://localhost/api/tasks/abc/confirm", {
        method: "POST",
        headers: { origin: "https://evil.example" },
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(403);
  });

  it("returns 401 for attachment download", async () => {
    const response = await getAttachment(
      new Request("http://localhost/api/attachments/abc"),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(401);
  });

  it("returns 401 for GitHub installation unlink", async () => {
    const response = await deleteGithubInstallation(
      new Request("http://localhost/api/github/installations/42", { method: "DELETE" }),
      { params: Promise.resolve({ installationId: "42" }) },
    );
    expect(response.status).toBe(401);
  });

  it("rejects a GitHub webhook with a missing or invalid signature", async () => {
    const missing = await postGithubWebhook(
      new Request("http://localhost/api/github/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-github-event": "pull_request" },
        body: JSON.stringify({ action: "closed" }),
      }),
    );
    expect(missing.status).toBe(401);
    const invalid = await postGithubWebhook(
      new Request("http://localhost/api/github/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "pull_request",
          "x-hub-signature-256": "sha256=deadbeef",
        },
        body: JSON.stringify({ action: "closed" }),
      }),
    );
    expect(invalid.status).toBe(401);
  });

  it("returns 401 for cron without secret", async () => {
    expect((await cleanupCron(new Request("http://localhost/api/cron/cleanup-temp-memory"))).status).toBe(401);
    expect((await compactCron(new Request("http://localhost/api/cron/compact-main"))).status).toBe(401);
    expect((await notifyCron(new Request("http://localhost/api/cron/notify-reminders"))).status).toBe(401);
    expect((await watchStalledCron(new Request("http://localhost/api/cron/watch-stalled-tasks"))).status).toBe(401);
  });

  it("returns 401 for notification subscribe, test, and reminder routes", async () => {
    expect(
      (
        await postPushSubscription(
          new Request("http://localhost/api/notifications/subscribe", {
            method: "POST",
            body: JSON.stringify({
              endpoint: "https://fcm.googleapis.com/fcm/send/abc",
              keys: { p256dh: "abc", auth: "def" },
            }),
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await deletePushSubscription(
          new Request("http://localhost/api/notifications/subscribe", {
            method: "DELETE",
            body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/abc" }),
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await postTestNotification(
          new Request("http://localhost/api/notifications/test", { method: "POST" }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await patchReminder(
          new Request("http://localhost/api/notifications/reminder", {
            method: "PATCH",
            body: JSON.stringify({ reminderMinutes: 15 }),
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("cannot enable test auth in production", () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    process.env.BUSYBOY_TEST_AUTH = "1";
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    expect(isTestAuthEnabled()).toBe(false);
    env.NODE_ENV = previousNode;
    process.env.VERCEL_ENV = "production";
    env.NODE_ENV = "development";
    expect(isTestAuthEnabled()).toBe(false);
    env.NODE_ENV = previousNode;
    process.env.VERCEL_ENV = previousVercel;
  });

  it("hides the grouping fixture route in production even with test auth headers", async () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    process.env.BUSYBOY_TEST_AUTH = "1";
    try {
      const response = await seedGroupingFixture(
        authedRequest("http://localhost/api/tasks/test-grouping-fixture", {
          method: "POST",
        }),
      );
      expect(response.status).toBe(404);
    } finally {
      env.NODE_ENV = previousNode;
      process.env.VERCEL_ENV = previousVercel;
    }
  });

  it("hides the visual fixture route in production even with test auth headers", async () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    process.env.BUSYBOY_TEST_AUTH = "1";
    try {
      const response = await seedVisualFixture(
        authedRequest("http://localhost/api/tasks/test-visual-fixture", {
          method: "POST",
        }),
      );
      expect(response.status).toBe(404);
    } finally {
      env.NODE_ENV = previousNode;
      process.env.VERCEL_ENV = previousVercel;
    }
  });

  it("hides the recovery fixture route in production even with test auth headers", async () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    process.env.BUSYBOY_TEST_AUTH = "1";
    try {
      const response = await seedRecoveryFixture(
        authedRequest("http://localhost/api/tasks/test-recovery-fixture", {
          method: "POST",
          body: JSON.stringify({}),
        }),
      );
      expect(response.status).toBe(404);
    } finally {
      env.NODE_ENV = previousNode;
      process.env.VERCEL_ENV = previousVercel;
    }
  });

  it("hides the legacy plan fixture route in production even with test auth headers", async () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    process.env.BUSYBOY_TEST_AUTH = "1";
    try {
      const response = await seedLegacyFixture(
        authedRequest("http://localhost/api/tasks/test-legacy-fixture", {
          method: "POST",
          body: JSON.stringify({ projectId: "missing", enable: true }),
        }),
      );
      expect(response.status).toBe(404);
    } finally {
      env.NODE_ENV = previousNode;
      process.env.VERCEL_ENV = previousVercel;
    }
  });
});

describe("authenticated access", () => {
  it("allows messages when test auth headers are present", async () => {
    await resetDbForTests();
    const response = await postMessages(
      authedRequest("http://localhost/api/messages", {
        method: "POST",
        body: JSON.stringify({ content: "hello" }),
      }),
    );
    expect(response.status).toBe(202);
  });
});
