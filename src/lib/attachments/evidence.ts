import "server-only";

import { createScopedDb } from "../db/scoped";
import { newId } from "../ids";
import { attachmentHref, type PublicAttachment } from "./limits";
import { toPublicAttachment } from "./public";
import { attachmentStorageKey, putAttachmentBytes } from "./storage";
import { publicAppOrigin } from "../env";

export async function persistTaskScreenshots(input: {
  userId: string;
  taskId: string;
  screenshots: Array<{
    filename: string;
    bytes: Buffer;
    mediaType?: string;
  }>;
}): Promise<PublicAttachment[]> {
  if (input.screenshots.length === 0) return [];
  const db = createScopedDb(input.userId);
  const saved: PublicAttachment[] = [];
  for (const shot of input.screenshots) {
    const id = newId();
    const storageKey = attachmentStorageKey(input.userId, id);
    const contentType = shot.mediaType || "image/png";
    await putAttachmentBytes(storageKey, shot.bytes, contentType);
    const row = await db.insertAttachment({
      id,
      filename: shot.filename,
      contentType,
      sizeBytes: shot.bytes.byteLength,
      kind: "image",
      storageKey,
      taskId: input.taskId,
      purpose: "screenshot",
    });
    saved.push(toPublicAttachment(row));
  }
  return saved;
}

export function screenshotMarkdownLinks(
  screenshots: PublicAttachment[],
  origin = publicAppOrigin(),
): string[] {
  return screenshots.map((shot) => {
    const href = `${origin.replace(/\/$/, "")}${attachmentHref(shot.id)}`;
    return `[${shot.filename}](${href})`;
  });
}
