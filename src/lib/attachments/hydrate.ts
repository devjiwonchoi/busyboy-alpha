import "server-only";

import { createScopedDb } from "../db/scoped";
import { toPublicAttachment } from "./public";
import type { PublicAttachment } from "./limits";

export async function hydrateMessageAttachments<
  T extends { id: string; payload?: Record<string, unknown> | null },
>(userId: string, rows: T[]): Promise<Array<T & { attachments: PublicAttachment[] }>> {
  const db = createScopedDb(userId);
  const stored = await db.listAttachmentsForMessageIds(rows.map((row) => row.id));
  const byMessage = new Map<string, PublicAttachment[]>();
  for (const row of stored) {
    if (!row.messageId) continue;
    const list = byMessage.get(row.messageId) ?? [];
    list.push(toPublicAttachment(row));
    byMessage.set(row.messageId, list);
  }
  return rows.map((row) => {
    const attachments = byMessage.get(row.id) ?? [];
    return {
      ...row,
      attachments,
      payload: {
        ...(row.payload ?? {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      },
    };
  });
}

export async function listPublicTaskAttachments(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const rows = await db.listTaskAttachments(taskId, "upload");
  return rows.map(toPublicAttachment);
}

export async function listPublicTaskScreenshots(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const rows = await db.listTaskAttachments(taskId, "screenshot");
  return rows.map(toPublicAttachment);
}

export async function hydratePublicTaskFiles<T extends { id: string }>(
  userId: string,
  rows: T[],
): Promise<Array<T & { attachments: PublicAttachment[]; screenshots: PublicAttachment[] }>> {
  const db = createScopedDb(userId);
  const stored = await db.listAttachmentsForTaskIds(rows.map((row) => row.id));
  const uploads = new Map<string, PublicAttachment[]>();
  const screenshots = new Map<string, PublicAttachment[]>();
  for (const row of stored) {
    if (!row.taskId) continue;
    const target = row.purpose === "screenshot" ? screenshots : uploads;
    const list = target.get(row.taskId) ?? [];
    list.push(toPublicAttachment(row));
    target.set(row.taskId, list);
  }
  return rows.map((row) => ({
    ...row,
    attachments: uploads.get(row.id) ?? [],
    screenshots: screenshots.get(row.id) ?? [],
  }));
}
