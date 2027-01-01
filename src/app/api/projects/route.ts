import { listProjectOverviews } from "@/lib/projects";
import { withAuth } from "@/lib/with-auth";

export const maxDuration = 30;

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    try {
      const overview = await listProjectOverviews(user.id);
      return Response.json(overview, {
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load projects.";
      return Response.json(
        { error: message },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  });
}
