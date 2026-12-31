import { getProjectDetail } from "@/lib/projects";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    const detail = await getProjectDetail(user.id, id);
    if (!detail) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    return Response.json(detail, {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}
