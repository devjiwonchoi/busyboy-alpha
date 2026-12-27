import "server-only";

import { cronSecret } from "./env";

export async function withCronSecret(
  request: Request,
  handler: () => Promise<Response>,
): Promise<Response> {
  const expected = cronSecret();
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected || token !== expected) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return handler();
}
