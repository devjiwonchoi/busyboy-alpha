import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    const db = createScopedDb(user.id);
    const existing = await db.getMemory(id);
    if (!existing) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    await db.deleteMemory(id);
    return Response.json({ ok: true });
  });
}
