import { contentDispositionFor } from "@/lib/attachments/validate";
import { getAttachmentBytes } from "@/lib/attachments/storage";
import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    if (!id || id.includes("..") || id.includes("/") || id.includes("\\") || id.includes("\0")) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const db = createScopedDb(user.id);
    const row = await db.getAttachment(id);
    if (!row) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const bytes = await getAttachmentBytes(row.storageKey);
    if (!bytes) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    const kind =
      row.kind === "image" || row.kind === "pdf" || row.kind === "text"
        ? row.kind
        : "text";
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": row.contentType,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": contentDispositionFor(row.filename, kind),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  });
}
