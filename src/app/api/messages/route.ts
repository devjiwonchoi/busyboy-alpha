export const maxDuration = 300;

import { captureGatewayOidcToken, runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { insertReplyProgress } from "@/lib/agent/reply-progress";
import { toPublicAttachment } from "@/lib/attachments/public";
import { createScopedDb } from "@/lib/db/scoped";
import { isTestAuthEnabled } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { scheduleBackground } from "@/lib/schedule";
import { messagesThroughSeq } from "@/lib/sse-poll";
import { scheduleUserChatReconcile } from "@/lib/chat-reconcile";
import { quoteFromMessage } from "@/lib/reply-quote";
import { postMessageSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

async function publicMessages(
  userId: string,
  rows: Awaited<ReturnType<ReturnType<typeof createScopedDb>["listMainMessages"]>>,
) {
  const { hydrateMessageAttachments } = await import("@/lib/attachments/hydrate");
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

function parsePositiveInt(request: Request, key: string): number {
  const raw = new URL(request.url).searchParams.get(key);
  const value = raw ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function timingHeader(parts: Record<string, number>): string {
  return Object.entries(parts)
    .map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`)
    .join(", ");
}

function chatHeaders(parts: Record<string, number>): HeadersInit {
  return {
    "Cache-Control": "private, no-store",
    "Server-Timing": timingHeader(parts),
  };
}

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const started = Date.now();
    const db = createScopedDb(user.id);
    const afterSeq = parsePositiveInt(request, "afterSeq");
    const beforeSeq = parsePositiveInt(request, "beforeSeq");
    if (afterSeq > 0) {
      // Snapshot the cursor first so a reply inserted during this read cannot
      // advance latestSeq past a message the client never received.
      const cursorStarted = Date.now();
      const latestSeq = await db.maxUserStreamSeq();
      const readStarted = Date.now();
      const rows = messagesThroughSeq(
        await db.listMainMessagesAfter(afterSeq),
        latestSeq,
      );
      const { presentChatMessages } = await import("@/lib/chat-history");
      const presented = await presentChatMessages(user.id, rows);
      const messages = await publicMessages(user.id, presented);
      return Response.json(
        { messages, latestSeq, hasMore: false },
        {
          headers: chatHeaders({
            cursor: readStarted - cursorStarted,
            read: Date.now() - readStarted,
            total: Date.now() - started,
          }),
        },
      );
    }

    scheduleUserChatReconcile(user.id);
    const cursorStarted = Date.now();
    const latestSeq = await db.maxUserStreamSeq();
    const readStarted = Date.now();
    const { CHAT_PAGE_SIZE, mergeChatRows, presentChatMessages } = await import(
      "@/lib/chat-history"
    );
    const page = await db.listMainMessagesPage({
      limit: CHAT_PAGE_SIZE,
      beforeSeq: beforeSeq || undefined,
    });
    const pageRows = messagesThroughSeq(page.rows, latestSeq);
    let rows = pageRows;
    if (!beforeSeq) {
      const oldestSeq = pageRows[0]?.seq ?? 0;
      const confirmations = (await db.listMainConfirmationMessages()).filter(
        (row) => (row.seq ?? 0) < oldestSeq && (row.seq ?? 0) <= latestSeq,
      );
      rows = mergeChatRows(pageRows, confirmations);
    }
    const presented = await presentChatMessages(user.id, rows);
    const messages = await publicMessages(user.id, presented);
    const oldestSeq = pageRows[0]?.seq ?? messages[0]?.seq ?? 0;
    return Response.json(
      {
        messages,
        latestSeq,
        hasMore: page.hasMore,
        oldestSeq,
      },
      {
        headers: chatHeaders({
          cursor: readStarted - cursorStarted,
          read: Date.now() - readStarted,
          total: Date.now() - started,
        }),
      },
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
    scheduleBackground(async () => {
      const { runMainRouter } = await import("@/lib/agent/main");
      await runWithCapturedGatewayAuth(oidcToken, () =>
        runMainRouter(user.id, message.id),
      );
    });

    return Response.json({ id: message.id, accepted: true }, { status: 202 });
  });
}
