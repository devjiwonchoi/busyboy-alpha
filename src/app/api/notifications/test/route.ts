import { createScopedDb } from "@/lib/db/scoped";
import { sendPushToUser } from "@/lib/notifications/push";
import { isPushConfigured } from "@/lib/notifications/vapid";
import { withAuth } from "@/lib/with-auth";

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isPushConfigured()) {
      return Response.json({ error: "Notifications not configured" }, { status: 503 });
    }
    const subscriptions = await createScopedDb(user.id).listPushSubscriptions();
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
