import "server-only";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { isEmailAllowed, isTestAuthEnabled } from "./env";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
};

const TEST_COOKIE = "busyboy_test_user";

export function testUserFromRequest(request: Request): SessionUser | null {
  if (!isTestAuthEnabled()) return null;
  const headerId = request.headers.get("x-test-user-id")?.trim();
  const headerEmail = request.headers.get("x-test-user-email")?.trim();
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${TEST_COOKIE}=([^;]+)`));
  const cookieId = match?.[1] ? decodeURIComponent(match[1]) : "";
  const id = headerId || cookieId;
  if (!id) return null;
  const email = headerEmail || `${id}@example.com`;
  return { id, email, name: id };
}

export async function getSessionUser(request?: Request): Promise<SessionUser | null> {
  if (request) {
    const testUser = testUserFromRequest(request);
    if (testUser) return testUser;
  }

  const hdrs = request ? sessionHeadersFromRequest(request) : await headers();

  if (!request && isTestAuthEnabled()) {
    const headerId = hdrs.get("x-test-user-id")?.trim();
    const headerEmail = hdrs.get("x-test-user-email")?.trim();
    const cookie = hdrs.get("cookie") ?? "";
    const match = cookie.match(new RegExp(`${TEST_COOKIE}=([^;]+)`));
    const cookieId = match?.[1] ? decodeURIComponent(match[1]) : "";
    const id = headerId || cookieId || "tester";
    const email = headerEmail || `${id}@example.com`;
    return { id, email, name: id };
  }

  const readSession = async () => {
    const { getAuth } = await import("./auth");
    const auth = await getAuth();
    if (!auth) return null;
    const session = await auth.api.getSession({ headers: hdrs });
    const email = session?.user?.email;
    if (!session?.user?.id || !isEmailAllowed(email)) return null;
    if (session.user.emailVerified !== true) return null;
    return {
      id: session.user.id,
      email: email ?? "",
      name: session.user.name ?? email ?? session.user.id,
    };
  };

  try {
    return await readSession();
  } catch (error) {
    unstable_rethrow(error);
    if (!hdrs.get("cookie")) return null;
    try {
      return await readSession();
    } catch (retryError) {
      unstable_rethrow(retryError);
      return null;
    }
  }
}

/** Copy Cookie onto a Headers object Better Auth can read on real sessions. */
export function sessionHeadersFromRequest(request: Request): Headers {
  const hdrs = new Headers(request.headers);
  const cookie = request.headers.get("cookie");
  if (cookie && !hdrs.get("cookie")) hdrs.set("cookie", cookie);
  return hdrs;
}

export { TEST_COOKIE };
