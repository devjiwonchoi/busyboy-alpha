import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getTask } from "@/app/api/tasks/[id]/route";
import { getAuth, resetAuthForTests } from "@/lib/auth";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { provisionPasswordUser } from "@/lib/provision-user";
import { getSessionUser } from "@/lib/session";

const ALLOWED_EMAIL = "tester@example.com";
const PASSWORD = "correct-horse-battery";

function cookieHeaderFrom(headers: Headers): string {
  const cookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  return cookies
    .map((value) => value.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

describe("live task read with a real Better Auth session", () => {
  beforeEach(async () => {
    resetAuthForTests();
    await resetDbForTests();
    process.env.BUSYBOY_TEST_AUTH = "0";
  });

  afterEach(() => {
    process.env.BUSYBOY_TEST_AUTH = "1";
  });

  it("returns the signed-in user's task for cookie auth and 401 without a session", async () => {
    const provisioned = await provisionPasswordUser({
      email: ALLOWED_EMAIL,
      password: PASSWORD,
      name: "Tester",
      emailVerified: true,
    });
    const db = createScopedDb(provisioned.id);
    const task = await db.insertTask({
      intention: "Refresh the live card",
      endState: "Cookie session can read it",
      steps: ["Plan"],
      priority: "medium",
      status: "in_progress",
    });

    const auth = await getAuth();
    const signedIn = await auth.api.signInEmail({
      body: { email: ALLOWED_EMAIL, password: PASSWORD },
      returnHeaders: true,
    });
    const cookie = cookieHeaderFrom(signedIn.headers);
    expect(cookie).toMatch(/session_token=/);

    const sessionUser = await getSessionUser(
      new Request(`http://localhost/api/tasks/${task.id}?live=1`, {
        headers: {
          cookie,
          "content-type": "application/json",
        },
      }),
    );
    expect(sessionUser?.id).toBe(provisioned.id);

    const live = await getTask(
      new Request(`http://localhost/api/tasks/${task.id}?live=1`, {
        headers: {
          cookie,
          "content-type": "application/json",
        },
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(live.status).toBe(200);
    expect(live.headers.get("Cache-Control")).toContain("no-store");
    const body = (await live.json()) as { task: { id: string } };
    expect(body.task.id).toBe(task.id);

    const unauthenticated = await getTask(
      new Request(`http://localhost/api/tasks/${task.id}?live=1`, {
        headers: { "content-type": "application/json" },
      }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers.get("Cache-Control")).toContain("no-store");
  });
});
