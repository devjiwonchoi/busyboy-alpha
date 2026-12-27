import { createScopedDb } from "@/lib/db/scoped";
import { isGitHubAppConfigured } from "@/lib/env";
import {
  GITHUB_INSTALL_STATE_COOKIE,
  GithubAppError,
  assertCallerOwnsInstallation,
  clearGithubInstallStateCookie,
  exchangeGithubUserCode,
  fetchGithubAuthenticatedUser,
  fetchGithubInstallation,
  githubAppCallbackUrl,
  listUserInstallationRepos,
  readCookie,
  verifyGithubInstallState,
} from "@/lib/github-app";
import { withAuth } from "@/lib/with-auth";

function redirectHome(request: Request): Response {
  const url = new URL("/", request.url);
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

    const code = url.searchParams.get("code")?.trim() ?? "";
    if (!code) {
      return Response.json(
        { error: "GitHub OAuth code is required" },
        { status: 400 },
      );
    }

    const installationId = url.searchParams.get("installation_id")?.trim() ?? "";
    if (!installationId) {
      return Response.json(
        { error: "GitHub installation id is required" },
        { status: 400 },
      );
    }

    try {
      const userAccessToken = await exchangeGithubUserCode({
        code,
        redirectUri: githubAppCallbackUrl(request),
      });
      await assertCallerOwnsInstallation({
        installationId,
        userAccessToken,
      });
      const githubUser = await fetchGithubAuthenticatedUser(userAccessToken);
      const { allowedRepos, writableRepos } = await listUserInstallationRepos(
        userAccessToken,
        installationId,
      );
      const installation = await fetchGithubInstallation(installationId);
      const db = createScopedDb(user.id);
      await db.upsertGithubInstallation({
        ...installation,
        allowedRepos,
        writableRepos,
        githubUserId: githubUser.id,
        githubUserLogin: githubUser.login,
      });
      return redirectHome(request);
    } catch (error) {
      const status = error instanceof GithubAppError ? error.status : 403;
      const message =
        error instanceof GithubAppError
          ? error.message
          : "GitHub installation could not be verified";
      return Response.json({ error: message }, { status });
    }
  });
}
