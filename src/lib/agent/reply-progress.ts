import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  replyProgressLabel,
  type ReplyProgressPhase,
} from "../reply-progress";

export async function insertReplyProgress(
  userId: string,
  inReplyTo: string,
  phase: ReplyProgressPhase,
) {
  const db = createScopedDb(userId);
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: replyProgressLabel(phase),
    payload: {
      replyProgress: true,
      inReplyTo,
      phase,
      ...(phase === "searching" ? { webSearch: true } : {}),
    },
  });
}
