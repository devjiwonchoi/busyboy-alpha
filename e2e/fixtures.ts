import { randomUUID } from "node:crypto";
import { test as base, expect } from "@playwright/test";
import { connectMockGithub } from "./github-connect";

export type E2eUser = {
  id: string;
  email: string;
  headers: {
    "x-test-user-id": string;
    "x-test-user-email": string;
    "Cache-Control": string;
  };
};

function createE2eUser(): E2eUser {
  const id = `e2e${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const email = `${id}@example.com`;
  return {
    id,
    email,
    headers: {
      "x-test-user-id": id,
      "x-test-user-email": email,
      "Cache-Control": "no-cache",
    },
  };
}

export const test = base.extend<{
  e2eUser: E2eUser;
  githubConnected: boolean;
  githubSetup: void;
}>({
  githubConnected: [true, { option: true }],
  e2eUser: [
    async ({ context, baseURL }, provide) => {
      const user = createE2eUser();
      const origin = baseURL ?? "http://127.0.0.1:3000";
      await context.addCookies([
        {
          name: "busyboy_test_user",
          value: user.id,
          url: origin,
        },
      ]);
      await context.setExtraHTTPHeaders({
        "x-test-user-id": user.id,
        "x-test-user-email": user.email,
      });
      await provide(user);
    },
    { auto: true },
  ],
  request: async ({ playwright, e2eUser, baseURL }, provide) => {
    const request = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: {
        "x-test-user-id": e2eUser.id,
        "x-test-user-email": e2eUser.email,
      },
    });
    await provide(request);
    await request.dispose();
  },
  githubSetup: [
    async ({ page, githubConnected }, provide) => {
      if (githubConnected) {
        await connectMockGithub(page);
      }
      await provide();
    },
    { auto: true },
  ],
});

export { expect };
export type { Locator, Page, APIRequestContext } from "@playwright/test";
