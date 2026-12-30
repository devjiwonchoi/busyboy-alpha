import "server-only";

import { createScopedDb } from "../db/scoped";
import { MAX_EXTRACTED_TEXT_CHARS, type PublicAttachment } from "./limits";
import { toPublicAttachment } from "./public";
import { assertOwnedStorageKey, getAttachmentBytes } from "./storage";

export type ModelAttachment = PublicAttachment & {
  bytes: Uint8Array;
  text?: string;
};

export function summarizeAttachments(attachments: PublicAttachment[]): string {
  if (attachments.length === 0) return "";
  return attachments
    .map((item) => `${item.filename} (${item.kind}, ${item.contentType})`)
    .join(", ");
}

export function messageTextWithAttachments(
  content: string,
  attachments: PublicAttachment[],
): string {
  const summary = summarizeAttachments(attachments);
  if (!summary) return content;
  const prefix = content.trim() || "(no text)";
  return `${prefix}\n[attachments: ${summary}]`;
}

export async function loadModelAttachments(
  userId: string,
  attachmentIds: string[],
): Promise<ModelAttachment[]> {
  if (attachmentIds.length === 0) return [];
  const db = createScopedDb(userId);
  const loaded: ModelAttachment[] = [];
  for (const id of attachmentIds) {
    const row = await db.getAttachment(id);
    if (!row) {
      throw new Error("Attachment could not be read");
    }
    const storageKey = assertOwnedStorageKey(userId, row.id, row.storageKey);
    const bytes = await getAttachmentBytes(storageKey);
    if (!bytes) {
      throw new Error("Attachment could not be read");
    }
    const publicRow = toPublicAttachment(row);
    const text =
      publicRow.kind === "text"
        ? bytes.toString("utf8").slice(0, MAX_EXTRACTED_TEXT_CHARS)
        : undefined;
    loaded.push({ ...publicRow, bytes, text });
  }
  return loaded;
}

export function extractedAttachmentText(attachments: ModelAttachment[]): string {
  const blocks = attachments
    .filter((item) => item.kind === "text" && item.text)
    .map((item) => `File ${item.filename}:\n${item.text}`);
  return blocks.join("\n\n");
}
