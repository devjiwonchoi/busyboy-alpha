import { isTestAuthEnabled } from "@/lib/env";
import { getSessionUser } from "@/lib/session";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    return Response.json({
      user,
      testAuth: isTestAuthEnabled(),
    });
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json({ user });
}
