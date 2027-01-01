import { createScopedDb } from "@/lib/db/scoped";
import { sendPushToUser } from "@/lib/notifications/push";
import { isPushConfigured, pushNotConfiguredResponse } from "@/lib/notifications/vapid";
import { notificationTag } from "@/lib/notifications/types";
import { withAuth } from "@/lib/with-auth";

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isPushConfigured()) {
      return pushNotConfiguredResponse();
    }
    const db = createScopedDb(user.id);
    const subscriptions = await db.listPushSubscriptions();
    if (subscriptions.length === 0) {
      return Response.json(
        { error: "Enable notifications before sending a test." },
        { status: 400 },
      );
    }
    const result = await sendPushToUser(user.id, {
      title: "BusyBoy",
      body: "Test notification delivered.",
      url: "/settings",
      eventType: "test",
      tag: notificationTag({ state: "test", fallback: user.id }),
      badge: await db.countNeedsYouItems(),
    });
    if (result.sent === 0) {
      return Response.json(
        { error: "The test notification could not be delivered." },
        { status: 502 },
      );
    }
    return Response.json({ ok: true, sent: result.sent });
  });
}
