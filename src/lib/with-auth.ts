import "server-only";

import { getSessionUser, type SessionUser } from "./session";

export async function withAuth(
  request: Request,
  handler: (user: SessionUser) => Promise<Response>,
): Promise<Response> {
  const user = await getSessionUser(request);
  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return handler(user);
}
