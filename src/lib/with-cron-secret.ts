import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { cronSecret } from "./env";

function secretsMatch(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export async function withCronSecret(
  request: Request,
  handler: () => Promise<Response>,
): Promise<Response> {
  const expected = cronSecret();
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected || !secretsMatch(token, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return handler();
}
