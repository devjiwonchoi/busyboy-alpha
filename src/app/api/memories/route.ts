import { createScopedDb } from "@/lib/db/scoped";
import { listExportedRetros } from "@/lib/retros";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const memories = await db.listMemories();
    const retros = await listExportedRetros(user.id);
    return Response.json(
      {
        memories: memories.map((row) => ({
          id: row.id,
          scope: row.scope,
          projectId: row.projectId,
          content: row.content,
          expiresAt: row.expiresAt,
          createdAt: row.createdAt,
        })),
        retros,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
