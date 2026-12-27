import { createScopedDb } from "@/lib/db/scoped";
import { isGitHubAppConfigured } from "@/lib/env";
import {
  GITHUB_INSTALL_STATE_COOKIE,
  clearGithubInstallStateCookie,
  fetchGithubInstallation,
  readCookie,
  verifyGithubInstallState,
} from "@/lib/github-app";
import { withAuth } from "@/lib/with-auth";

function redirectHome(request: Request, error?: string): Response {
  const url = new URL("/", request.url);
  if (error) url.searchParams.set("github", error);
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      "Set-Cookie": clearGithubInstallStateCookie(),
    },
  });
}

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    if (!isGitHubAppConfigured()) {
      return Response.json(
        { error: "GitHub App is not configured" },
        { status: 503 },
      );
    }

    const url = new URL(request.url);
    const state = url.searchParams.get("state") ?? "";
    const cookieState = readCookie(request, GITHUB_INSTALL_STATE_COOKIE);
    if (
      !verifyGithubInstallState({
        state,
        cookieState,
        userId: user.id,
      })
    ) {
      return Response.json({ error: "Invalid GitHub install state" }, { status: 400 });
    }

    const installationId = url.searchParams.get("installation_id") ?? "";
    if (!installationId) {
      return redirectHome(request, "missing_installation");
    }

    try {
      const installation = await fetchGithubInstallation(installationId);
      const db = createScopedDb(user.id);
      await db.upsertGithubInstallation(installation);
      return redirectHome(request);
    } catch {
      return Response.json(
        { error: "GitHub installation could not be verified" },
        { status: 400 },
      );
    }
  });
}
