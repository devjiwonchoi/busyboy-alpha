import { createScopedDb } from "@/lib/db/scoped";
import { clampReminderMinutes, DEFAULT_REMINDER_MINUTES } from "@/lib/notifications/types";
import { isProductionRuntime } from "@/lib/env";
import {
  isPushConfigured,
  pushNotConfiguredResponse,
  vapidPublicKey,
} from "@/lib/notifications/vapid";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const [settings, subscriptions, needsYouCount] = await Promise.all([
      db.getUserSettings(),
      db.listPushSubscriptions(),
      db.countNeedsYouItems(),
    ]);
    const configured = isPushConfigured();
    if (!configured && isProductionRuntime()) {
      return pushNotConfiguredResponse();
    }
    return Response.json({
      configured,
      publicKey: configured ? vapidPublicKey() : null,
      subscribed: subscriptions.length > 0,
      subscriptionCount: subscriptions.length,
      needsYouCount,
      reminderMinutes: clampReminderMinutes(
        settings?.reminderMinutes ?? DEFAULT_REMINDER_MINUTES,
      ),
      status: configured ? "ready" : "not_configured",
      error: configured ? null : "Notifications not configured",
    });
  });
}
