export const maxDuration = 300;

import { captureGatewayOidcToken, runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { runMainRouter } from "@/lib/agent/main";
import { createScopedDb } from "@/lib/db/scoped";
import { rateLimit } from "@/lib/rate-limit";
import { scheduleBackground } from "@/lib/schedule";
import { postMessageSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const rows = await db.listMessages();
    return Response.json({ messages: rows });
  });
}

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    const limited = rateLimit(`messages:${user.id}`);
    if (!limited.ok) {
      return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const json = await request.json().catch(() => null);
    const parsed = postMessageSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }

    const db = createScopedDb(user.id);
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: parsed.data.content,
    });

    // Capture OIDC before after(); request context / x-vercel-oidc-token may be
    // unavailable once the 202 response has been sent.
    const oidcToken = await captureGatewayOidcToken(request);
    scheduleBackground(() =>
      runWithCapturedGatewayAuth(oidcToken, () => runMainRouter(user.id, message.id)),
    );

    return Response.json({ id: message.id, accepted: true }, { status: 202 });
  });
}
