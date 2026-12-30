import "server-only";

import { createScopedDb } from "../db/scoped";
import { toPublicAttachment } from "./public";
import type { PublicAttachment } from "./limits";

export async function hydrateMessageAttachments<
  T extends { id: string; payload?: Record<string, unknown> | null },
>(userId: string, rows: T[]): Promise<Array<T & { attachments: PublicAttachment[] }>> {
  const db = createScopedDb(userId);
  return Promise.all(
    rows.map(async (row) => {
      const stored = await db.listMessageAttachments(row.id);
      const attachments = stored.map(toPublicAttachment);
      return {
        ...row,
        attachments,
        payload: {
          ...(row.payload ?? {}),
          ...(attachments.length > 0 ? { attachments } : {}),
        },
      };
    }),
  );
}

export async function listPublicTaskAttachments(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const rows = await db.listTaskAttachments(taskId);
  return rows.map(toPublicAttachment);
}
