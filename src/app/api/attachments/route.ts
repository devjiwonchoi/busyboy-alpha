import {
  MAX_ATTACHMENT_BYTES,
  ATTACHMENT_UPLOAD_FAILED,
} from "@/lib/attachments/limits";
import { toPublicAttachment } from "@/lib/attachments/public";
import {
  AttachmentStorageError,
  attachmentStorageKey,
  putAttachmentBytes,
} from "@/lib/attachments/storage";
import {
  AttachmentValidationError,
  validateAttachmentBytes,
} from "@/lib/attachments/validate";
import { createScopedDb } from "@/lib/db/scoped";
import { newId } from "@/lib/ids";
import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { rateLimit } from "@/lib/rate-limit";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { withAuth } from "@/lib/with-auth";

export const maxDuration = 60;

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const limited = rateLimit(`attachments:${user.id}`, 40);
    if (!limited.ok) {
      return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_ATTACHMENT_BYTES + 64_000) {
      return Response.json({ error: "File is too large (max 10 MB)." }, { status: 413 });
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: "Choose a file to attach." }, { status: 400 });
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      return Response.json({ error: "File is too large (max 10 MB)." }, { status: 413 });
    }

    try {
      const bytes = Buffer.from(await file.arrayBuffer());
      const validated = validateAttachmentBytes({
        bytes,
        filename: file.name,
        declaredType: file.type,
      });
      const id = newId();
      const storageKey = attachmentStorageKey(user.id, id);
      await runWithGatewayAuth(request, () =>
        putAttachmentBytes(storageKey, validated.bytes, validated.contentType),
      );
      const db = createScopedDb(user.id);
      const row = await db.insertAttachment({
        id,
        filename: validated.filename,
        contentType: validated.contentType,
        sizeBytes: validated.sizeBytes,
        kind: validated.kind,
        storageKey,
      });
      return Response.json({ attachment: toPublicAttachment(row) }, { status: 201 });
    } catch (error) {
      if (error instanceof AttachmentValidationError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof AttachmentStorageError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      console.error("[busyboy] Attachment upload failed", error);
      return Response.json({ error: ATTACHMENT_UPLOAD_FAILED }, { status: 500 });
    }
  });
}
