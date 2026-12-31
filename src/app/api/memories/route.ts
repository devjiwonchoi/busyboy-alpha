import { createScopedDb } from "@/lib/db/scoped";
import {
  memoryLayerOf,
  memoryPresentation,
  normalizeMemoryLayer,
} from "@/lib/project-model";
import { listExportedRetros } from "@/lib/retros";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const url = new URL(request.url);
    const layer = normalizeMemoryLayer(url.searchParams.get("layer"));
    const projectId = url.searchParams.get("projectId");
    const [rows, projects, retros] = await Promise.all([
      db.listMemories(),
      db.listListedProjects(),
      listExportedRetros(user.id),
    ]);
    const memories = rows
      .filter((row) => {
        if (projectId && row.projectId !== projectId) return false;
        if (!layer) return true;
        return memoryLayerOf(row.scope) === layer;
      })
      .map((row) => {
        const projectName =
          projects.find((project) => project.id === row.projectId)?.name ?? null;
        const presentation = memoryPresentation({
          scope: row.scope,
          writer: row.writer,
          kind: row.kind,
          projectName,
        });
        return {
          ...row,
          layer: memoryLayerOf(row.scope),
          ...presentation,
        };
      });
    return Response.json(
      { memories, projects, retros },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
