import { isGitHubAppConfigured } from "@/lib/env";
import {
  createGithubInstallState,
  githubAppInstallUrl,
  githubInstallStateCookie,
} from "@/lib/github-app";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    if (!isGitHubAppConfigured()) {
      return Response.json(
        { error: "GitHub App is not configured" },
        { status: 503 },
      );
    }

    try {
      const state = createGithubInstallState(user.id);
      return new Response(null, {
        status: 302,
        headers: {
          Location: githubAppInstallUrl(state),
          "Set-Cookie": githubInstallStateCookie(state),
        },
      });
    } catch {
      return Response.json(
        { error: "GitHub App is not configured" },
        { status: 503 },
      );
    }
  });
}
