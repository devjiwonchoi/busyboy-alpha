import { createScopedDb } from "@/lib/db/scoped";
import { isConnectorId } from "@/lib/connectors/types";
import { withAuth } from "@/lib/with-auth";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    if (!isConnectorId(id)) {
      return Response.json({ error: "Unknown connector" }, { status: 404 });
    }
    const db = createScopedDb(user.id);
    await db.deleteConnectorConnection(id);
    return Response.json({ ok: true });
  });
}
