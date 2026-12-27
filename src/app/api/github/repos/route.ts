import { listAccessibleGithubRepos } from "@/lib/github-app";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    try {
      const repos = await listAccessibleGithubRepos(user.id);
      return Response.json({ repos });
    } catch {
      return Response.json(
        { error: "GitHub repositories could not be listed" },
        { status: 502 },
      );
    }
  });
}
