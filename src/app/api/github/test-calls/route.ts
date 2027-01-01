import { githubCallCount } from "@/lib/task-github";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { withAuth } from "@/lib/with-auth";

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

export async function GET(request: Request) {
  if (!fixtureRouteEnabled()) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return withAuth(request, async (user) => {
    if (!fixtureRouteEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    return Response.json({ calls: githubCallCount(user.id) });
  });
}
