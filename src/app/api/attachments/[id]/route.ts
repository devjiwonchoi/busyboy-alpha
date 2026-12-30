import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/limits";
import { getAttachmentBytes, assertOwnedStorageKey } from "@/lib/attachments/storage";
import {
  contentDispositionFor,
  validateAttachmentBytes,
} from "@/lib/attachments/validate";
import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

const ATTACHMENT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    if (!id || !ATTACHMENT_ID.test(id)) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const db = createScopedDb(user.id);
    const row = await db.getAttachment(id);
    if (!row) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    let storageKey: string;
    try {
      storageKey = assertOwnedStorageKey(user.id, row.id, row.storageKey);
    } catch {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const bytes = await runWithGatewayAuth(request, () => getAttachmentBytes(storageKey));
    if (!bytes || bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    let validated;
    try {
      validated = validateAttachmentBytes({
        bytes,
        filename: row.filename,
        declaredType: row.contentType,
      });
    } catch {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    return new Response(new Uint8Array(validated.bytes), {
      status: 200,
      headers: {
        "Content-Type": validated.contentType,
        "Content-Length": String(validated.bytes.byteLength),
        "Content-Disposition": contentDispositionFor(
          validated.filename,
          validated.kind,
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Referrer-Policy": "no-referrer",
      },
    });
  });
}
