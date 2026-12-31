import { listProjectOverviews } from "@/lib/projects";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const overview = await listProjectOverviews(user.id);
    return Response.json(overview, {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}
