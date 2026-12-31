import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db/client";
import * as schema from "./db/schema";
import { isEmailAllowed } from "./env";

let authPromise: Promise<Awaited<ReturnType<typeof createAuth>>> | null = null;

function authTrustedOrigins(): string[] {
  const base = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const origins = new Set<string>([base, "http://127.0.0.1:3000", "http://localhost:3000"]);
  try {
    const url = new URL(base);
    const port = url.port ? `:${url.port}` : "";
    origins.add(`${url.protocol}//localhost${port}`);
    origins.add(`${url.protocol}//127.0.0.1${port}`);
  } catch {
    // Keep the default localhost origins when BETTER_AUTH_URL is invalid.
  }
  return [...origins];
}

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
      disableSignUp: true,
    },
    trustedOrigins: authTrustedOrigins(),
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
  authPromise ??= createAuth().catch((error) => {
    authPromise = null;
    throw error;
  });
  return authPromise;
}

export function resetAuthForTests() {
  authPromise = null;
}
