export const maxDuration = 300;

import { captureGatewayOidcToken, runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { runMainRouter } from "@/lib/agent/main";
import { insertReplyProgress } from "@/lib/agent/reply-progress";
import { hydrateMessageAttachments } from "@/lib/attachments/hydrate";
import { toPublicAttachment } from "@/lib/attachments/public";
import { createScopedDb } from "@/lib/db/scoped";
import { isTestAuthEnabled } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { scheduleBackground } from "@/lib/schedule";
import { messagesThroughSeq } from "@/lib/sse-poll";
import { resolveStalePendingReplies } from "@/lib/stale-replies";
import { reconcileUserTasks } from "@/lib/task-watchdog";
import { quoteFromMessage } from "@/lib/reply-quote";
import { postMessageSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

async function publicMessages(
  userId: string,
  rows: Awaited<ReturnType<ReturnType<typeof createScopedDb>["listMainMessages"]>>,
) {
  const hydrated = await hydrateMessageAttachments(userId, rows);
  const { withCardOptions } = await import("@/lib/card-options");
  const { plainCardText, PLAIN_NEEDS_YOU_REASON, sanitizeConfirmationPayload } =
    await import("@/lib/card-copy");
  return hydrated.map((row) => {
    if (row.kind !== "confirmation") return row;
    const needsYouCard = Boolean(
      row.payload?.needsYouAction || row.payload?.recoveryExhausted,
    );
    const payload = needsYouCard
      ? withCardOptions(sanitizeConfirmationPayload(row.payload))
      : withCardOptions(row.payload);
    return {
      ...row,
      content: needsYouCard
        ? plainCardText(row.content, PLAIN_NEEDS_YOU_REASON)
        : row.content,
      payload,
    };
  });
}

function parseAfterSeq(request: Request): number {
  const raw = new URL(request.url).searchParams.get("afterSeq");
  const value = raw ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const afterSeq = parseAfterSeq(request);
    if (afterSeq > 0) {
      // Snapshot the cursor first so a reply inserted during this read cannot
      // advance latestSeq past a message the client never received.
      const latestSeq = await db.maxUserStreamSeq();
      const rows = messagesThroughSeq(
        await db.listMainMessagesAfter(afterSeq),
        latestSeq,
      );
      const messages = await publicMessages(user.id, rows);
      return Response.json(
        { messages, latestSeq },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    await reconcileUserTasks(user.id);
    const { reconcileActionCards } = await import("@/lib/task-lifecycle");
    await reconcileActionCards(user.id);
    await resolveStalePendingReplies(user.id);
    const latestSeq = await db.maxUserStreamSeq();
    const rows = messagesThroughSeq(await db.listMainMessages(), latestSeq);
    const messages = await publicMessages(user.id, rows);
    return Response.json(
      { messages, latestSeq },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    const limited = rateLimit(
      `messages:${user.id}`,
      isTestAuthEnabled() ? 300 : 30,
    );
    if (!limited.ok) {
      return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const json = await request.json().catch(() => null);
    const parsed = postMessageSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }

    const db = createScopedDb(user.id);
    const attachmentIds = [...new Set(parsed.data.attachmentIds)];
    const owned = await db.listAttachmentsByIds(attachmentIds);
    if (owned.length !== attachmentIds.length) {
      return Response.json({ error: "Attachment not found" }, { status: 400 });
    }
    if (owned.some((row) => row.messageId)) {
      return Response.json({ error: "Attachment already sent" }, { status: 400 });
    }

    const publicAttachments = owned.map(toPublicAttachment);
    let replyTo = null;
    if (parsed.data.replyToMessageId) {
      const quoted = await db.getMessage(parsed.data.replyToMessageId);
      if (!quoted) {
        return Response.json({ error: "Quoted message not found" }, { status: 400 });
      }
      replyTo = quoteFromMessage(quoted);
    }
    const payload =
      publicAttachments.length > 0 || replyTo
        ? {
            ...(publicAttachments.length > 0 ? { attachments: publicAttachments } : {}),
            ...(replyTo ? { replyTo } : {}),
          }
        : null;
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: parsed.data.content,
      payload,
      tainted: publicAttachments.length > 0,
    });
    if (attachmentIds.length > 0) {
      const bound = await db.bindAttachmentsToMessage(attachmentIds, message.id);
      if (bound.length !== attachmentIds.length) {
        return Response.json({ error: "Attachment not found" }, { status: 400 });
      }
    }

    await insertReplyProgress(user.id, message.id, "working");

    // Capture OIDC before after(); request context / x-vercel-oidc-token may be
    // unavailable once the 202 response has been sent.
    const oidcToken = await captureGatewayOidcToken(request);
    scheduleBackground(() =>
      runWithCapturedGatewayAuth(oidcToken, () => runMainRouter(user.id, message.id)),
    );

    return Response.json({ id: message.id, accepted: true }, { status: 202 });
  });
}
