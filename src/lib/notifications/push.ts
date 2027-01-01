import "server-only";

import { sendNotification, setVapidDetails } from "web-push";
import { isProductionRuntime } from "../env";
import { createScopedDb } from "../db/scoped";
import {
  isPushConfigured,
  reportMissingVapid,
  vapidPrivateKey,
  vapidPublicKey,
  vapidSubject,
} from "./vapid";
import type { NotificationPayload } from "./types";

let vapidReady = false;

function ensureVapid() {
  if (vapidReady) return;
  setVapidDetails(vapidSubject(), vapidPublicKey(), vapidPrivateKey());
  vapidReady = true;
}

function statusCodeOf(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? status : null;
}

export async function sendPushToUser(
  userId: string,
  payload: NotificationPayload,
): Promise<{ sent: number; removed: number; skipped: boolean }> {
  if (!isPushConfigured()) {
    if (isProductionRuntime()) {
      reportMissingVapid();
    }
    return { sent: 0, removed: 0, skipped: true };
  }
  ensureVapid();
  const db = createScopedDb(userId);
  const subscriptions = await db.listPushSubscriptions();
  const badge =
    typeof payload.badge === "number" && Number.isFinite(payload.badge)
      ? payload.badge
      : await db.countNeedsYouItems();
  const body = JSON.stringify({ ...payload, badge, userId });
  let sent = 0;
  let removed = 0;
  const now = Date.now();

  for (const subscription of subscriptions) {
    if (
      subscription.expirationTime &&
      subscription.expirationTime.getTime() <= now
    ) {
      await db.deletePushSubscriptionById(subscription.id);
      removed += 1;
      continue;
    }
    const owned = await db.getPushSubscriptionByEndpoint(subscription.endpoint);
    if (!owned || owned.id !== subscription.id) {
      continue;
    }
    try {
      await sendNotification(
        {
          endpoint: owned.endpoint,
          keys: {
            p256dh: owned.p256dh,
            auth: owned.auth,
          },
        },
        body,
        { TTL: 60 * 60 },
      );
      await db.markPushSubscriptionSuccess(owned.id);
      sent += 1;
    } catch (error) {
      const status = statusCodeOf(error);
      if (status === 404 || status === 410) {
        await db.deletePushSubscriptionById(subscription.id);
        removed += 1;
        continue;
      }
      await db.markPushSubscriptionFailure(owned.id);
      console.error("[busyboy] Push delivery failed", {
        userId,
        status,
        message: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  return { sent, removed, skipped: false };
}

export async function cleanupExpiredPushSubscriptions(): Promise<number> {
  const { getDb } = await import("../db/client");
  const { pushSubscriptions } = await import("../db/schema");
  const { lte, isNotNull, and } = await import("drizzle-orm");
  const db = await getDb();
  const deleted = await db
    .delete(pushSubscriptions)
    .where(
      and(
        isNotNull(pushSubscriptions.expirationTime),
        lte(pushSubscriptions.expirationTime, new Date()),
      ),
    )
    .returning({ id: pushSubscriptions.id });
  return deleted.length;
}
