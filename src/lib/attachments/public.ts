import type { AttachmentKind, PublicAttachment } from "./limits";

export function toPublicAttachment(row: {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  kind: string;
}): PublicAttachment {
  const kind: AttachmentKind =
    row.kind === "image" || row.kind === "pdf" || row.kind === "text"
      ? row.kind
      : "text";
  return {
    id: row.id,
    filename: row.filename,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    kind,
  };
}

export function attachmentsFromPayload(
  payload: Record<string, unknown> | null | undefined,
): PublicAttachment[] {
  const raw = payload?.attachments;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.filename !== "string") return [];
    return [
      toPublicAttachment({
        id: row.id,
        filename: row.filename,
        contentType: typeof row.contentType === "string" ? row.contentType : "application/octet-stream",
        sizeBytes: typeof row.sizeBytes === "number" ? row.sizeBytes : 0,
        kind: typeof row.kind === "string" ? row.kind : "text",
      }),
    ];
  });
}
