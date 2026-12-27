import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db/client";
import * as schema from "./db/schema";
import { isEmailAllowed } from "./env";

let authPromise: Promise<Awaited<ReturnType<typeof createAuth>>> | null = null;

async function createAuth() {
  const db = await getDb();
  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET ?? "dev-only-better-auth-secret-dev-only",
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    database: drizzleAdapter(db as never, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
    },
    trustedOrigins: [
      process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
      "http://127.0.0.1:3000",
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (created) => {
            if (!isEmailAllowed(created.email)) {
              throw new Error("Email is not on the allowlist");
            }
            return { data: created };
          },
        },
      },
    },
  });
}

export async function getAuth() {
  authPromise ??= createAuth();
  return authPromise;
}

export function resetAuthForTests() {
  authPromise = null;
}
