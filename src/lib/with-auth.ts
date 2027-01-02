import "server-only";

import { isClientDisconnectError } from "./client-disconnect";
import { getSessionUser, type SessionUser } from "./session";

export async function withAuth(
  request: Request,
  handler: (user: SessionUser) => Promise<Response>,
): Promise<Response> {
  const user = await getSessionUser(request);
  if (!user) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
  try {
    return await handler(user);
  } catch (error) {
    if (isClientDisconnectError(error) || request.signal.aborted) {
      return new Response(null, { status: 204 });
    }
    throw error;
  }
}
