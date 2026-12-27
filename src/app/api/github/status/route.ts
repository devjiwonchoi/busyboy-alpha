import { createScopedDb } from "@/lib/db/scoped";
import { getGithubToken, isGitHubAppConfigured } from "@/lib/env";
import { publicInstallationView } from "@/lib/github-app";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    const installations = await db.listGithubInstallations();
    return Response.json({
      configured: isGitHubAppConfigured(),
      installations: installations.map(publicInstallationView),
      fallbackPatConfigured: Boolean(getGithubToken()),
    });
  });
}
