import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ installationId: string }> },
) {
  return withAuth(request, async (user) => {
    const { installationId } = await context.params;
    if (!/^[0-9]{1,20}$/.test(installationId)) {
      return Response.json({ error: "Invalid GitHub installation id" }, { status: 400 });
    }
    const db = createScopedDb(user.id);
    const deleted = await db.deleteGithubInstallation(installationId);
    if (!deleted) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    return Response.json({ ok: true });
  });
}
