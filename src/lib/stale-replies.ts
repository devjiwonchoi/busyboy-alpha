import "server-only";

import { createScopedDb } from "./db/scoped";
import { formatErrorForUser } from "./format-error";
import {
  inReplyToId,
  isReplyProgressMessage,
  isUserChatMessage,
  openReplyTurns,
  withInReplyTo,
} from "./reply-progress";

export const STALE_REPLY_MS = 6 * 60 * 1000;
export const STALE_REPLY_ERROR =
  "This reply stopped before it finished. Send the message again.";

export function staleReplyMs(): number {
  const raw = process.env.BUSYBOY_STALE_REPLY_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return STALE_REPLY_MS;
}

function messageTime(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

export async function resolveStalePendingReplies(userId: string, now = Date.now()) {
  const db = createScopedDb(userId);
  const rows = await db.listMainMessages();
  const openTurns = openReplyTurns(rows);
  if (openTurns.length === 0) return rows;

  const timeout = staleReplyMs();
  for (const turn of openTurns) {
    const userMessage = rows.find((row) => row.id === turn.userMessageId);
    if (!userMessage || !isUserChatMessage(userMessage)) continue;

    const alreadyClosed = rows.some((row) => {
      if (isReplyProgressMessage(row) || isUserChatMessage(row)) return false;
      return inReplyToId(row.payload) === turn.userMessageId;
    });
    if (alreadyClosed) continue;

    const related = rows.filter(
      (row) =>
        row.id === turn.userMessageId || inReplyToId(row.payload) === turn.userMessageId,
    );
    const lastActivity = Math.max(
      messageTime(userMessage.createdAt),
      ...related.map((row) => messageTime(row.createdAt)),
    );
    if (now - lastActivity < timeout) continue;

    const formatted = formatErrorForUser(new Error(STALE_REPLY_ERROR));
    await db.insertMessage({
      role: "assistant",
      kind: "error",
      content: formatted.content || STALE_REPLY_ERROR,
      payload: withInReplyTo(turn.userMessageId, {
        errorName: formatted.errorName,
        statusCode: formatted.statusCode ?? null,
        message: STALE_REPLY_ERROR,
        staleReply: true,
      }),
    });
  }

  return db.listMainMessages();
}
