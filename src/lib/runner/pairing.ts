import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../db/client";
import { runner, runnerPairing } from "../db/schema";
import { createScopedDb } from "../db/scoped";
import { newId } from "../ids";
import type { RunnerCapabilities } from "../db/schema";

export const PAIRING_TTL_MS = 10 * 60_000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function pairingCode(): string {
  const bytes = randomBytes(8);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

export function newRunnerToken(): string {
  return `bbr_${randomBytes(24).toString("base64url")}`;
}

export async function startRunnerPairing(userId: string): Promise<{
  code: string;
  expiresAt: string;
}> {
  const code = pairingCode();
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  await createScopedDb(userId).insertRunnerPairing({
    id: newId(),
    codeHash: hashSecret(code),
    expiresAt,
  });
  return { code, expiresAt: expiresAt.toISOString() };
}

export async function completeRunnerPairing(input: {
  code: string;
  name: string;
  capabilities?: RunnerCapabilities;
}): Promise<{ runnerId: string; token: string; userId: string } | null> {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim() || "MacBook";
  if (!code) return null;
  const db = await getDb();
  const codeHash = hashSecret(code);
  const rows = await db
    .select()
    .from(runnerPairing)
    .where(and(eq(runnerPairing.codeHash, codeHash), isNull(runnerPairing.consumedAt)))
    .limit(1);
  const pairing = rows[0];
  if (!pairing || pairing.expiresAt.getTime() <= Date.now()) return null;

  const consumed = await db
    .update(runnerPairing)
    .set({ consumedAt: new Date() })
    .where(and(eq(runnerPairing.id, pairing.id), isNull(runnerPairing.consumedAt)))
    .returning();
  if (!consumed[0]) return null;

  const scoped = createScopedDb(pairing.userId);
  const existing = (await scoped.listRunners()).find(
    (row) => row.kind === "local" && row.name === name,
  );
  const runnerId = existing?.id ?? `local:${newId()}`;
  await scoped.upsertRunner({
    id: runnerId,
    kind: "local",
    name,
    lastHeartbeatAt: new Date(),
    capabilities: input.capabilities ?? {},
  });
  const token = newRunnerToken();
  await scoped.setRunnerTokenHash(runnerId, hashSecret(token));
  return { runnerId, token, userId: pairing.userId };
}

export async function runnerFromToken(token: string | null | undefined) {
  const value = token?.trim() ?? "";
  if (!value.startsWith("bbr_")) return null;
  const db = await getDb();
  const tokenHash = hashSecret(value);
  const rows = await db
    .select()
    .from(runner)
    .where(eq(runner.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row || row.kind !== "local" || !row.tokenHash) return null;
  if (!hashesEqual(row.tokenHash, tokenHash)) return null;
  return row;
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
}
