import "server-only";

import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "./db/client";
import { newId } from "./ids";

export async function provisionPasswordUser(input: {
  id?: string;
  email: string;
  password: string;
  name?: string;
  emailVerified?: boolean;
}): Promise<{ id: string; email: string }> {
  const db = await getDb();
  const email = input.email.trim().toLowerCase();
  const existing = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);
  if (existing[0]) {
    return { id: existing[0].id, email: existing[0].email };
  }

  const id = input.id?.trim() || newId();
  const now = new Date();
  await db.insert(schema.user).values({
    id,
    name: input.name?.trim() || email.split("@")[0] || "user",
    email,
    emailVerified: input.emailVerified ?? true,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.account).values({
    id: newId(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
  });
  return { id, email };
}
