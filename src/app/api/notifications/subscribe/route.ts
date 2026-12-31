import { createScopedDb } from "@/lib/db/scoped";
import { validatePushEndpoint, validatePushKeys } from "@/lib/notifications/endpoint";
import { isPushConfigured } from "@/lib/notifications/vapid";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const subscribeSchema = z.object({
  endpoint: z.string().trim().min(1).max(2048),
  keys: z.object({
    p256dh: z.string().trim().min(1).max(200),
    auth: z.string().trim().min(1).max(100),
  }),
  expirationTime: z.union([z.number(), z.string(), z.null()]).optional(),
});

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isPushConfigured()) {
      return Response.json({ error: "Notifications not configured" }, { status: 503 });
    }
    const json = await request.json().catch(() => null);
    const parsed = subscribeSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid push subscription" }, { status: 400 });
    }
    const endpointError = validatePushEndpoint(parsed.data.endpoint);
    if (endpointError) {
      return Response.json({ error: endpointError }, { status: 400 });
    }
    const keyError = validatePushKeys(parsed.data.keys);
    if (keyError) {
      return Response.json({ error: keyError }, { status: 400 });
    }
    const expiration =
      parsed.data.expirationTime == null || parsed.data.expirationTime === ""
        ? null
        : new Date(parsed.data.expirationTime);
    const row = await createScopedDb(user.id).upsertPushSubscription({
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent: request.headers.get("user-agent"),
      expirationTime:
        expiration && !Number.isNaN(expiration.getTime()) ? expiration : null,
    });
    return Response.json({
      subscribed: true,
      endpoint: row.endpoint,
    });
  });
}

export async function DELETE(request: Request) {
  return withAuth(request, async (user) => {
    const json = (await request.json().catch(() => null)) as
      | { endpoint?: unknown }
      | null;
    const endpoint = typeof json?.endpoint === "string" ? json.endpoint.trim() : "";
    const db = createScopedDb(user.id);
    if (endpoint) {
      await db.deletePushSubscription(endpoint);
    } else {
      const rows = await db.listPushSubscriptions();
      for (const row of rows) {
        await db.deletePushSubscription(row.endpoint);
      }
    }
    return Response.json({ subscribed: false });
  });
}
