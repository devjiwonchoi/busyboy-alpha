import "server-only";

import { sql } from "drizzle-orm";
import { loadUserGatewayApiKey } from "./ai-gateway-key";
import { getDb } from "./db/client";
import { user } from "./db/schema";
import { allowedEmails } from "./env";

function ownerEmail(): string | null {
  const explicit = process.env.BUSYBOY_OWNER_EMAIL?.trim().toLowerCase();
  if (explicit) return explicit;
  return allowedEmails()[0] ?? null;
}

const OWNER_KEY_TTL_MS = 30_000;

type OwnerFundingCache = {
  loadedAt: number;
  ownerUserId: string | null;
  apiKey: string | null;
  inflight?: Promise<void>;
};

const fundingState = globalThis as unknown as {
  busyboyOwnerGatewayFunding?: OwnerFundingCache;
};

export function resetOwnerGatewayFundingForTests(): void {
  delete fundingState.busyboyOwnerGatewayFunding;
}

export function getCachedOwnerGatewayApiKey(): string | undefined {
  const key = fundingState.busyboyOwnerGatewayFunding?.apiKey?.trim();
  return key ? key : undefined;
}

export function getCachedOwnerUserId(): string | undefined {
  const userId = fundingState.busyboyOwnerGatewayFunding?.ownerUserId?.trim();
  return userId ? userId : undefined;
}

async function findOwnerUserId(): Promise<string | null> {
  const email = ownerEmail();
  if (!email) return null;
  const db = await getDb();
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${email}`)
    .limit(1);
  return rows[0]?.id?.trim() || null;
}

async function loadOwnerFunding(): Promise<void> {
  const ownerUserId = await findOwnerUserId();
  let apiKey: string | null = null;
  if (ownerUserId) {
    try {
      apiKey = (await loadUserGatewayApiKey(ownerUserId)) ?? null;
    } catch {
      console.error("[busyboy] Failed to load the owner AI Gateway key");
      apiKey = null;
    }
  }
  fundingState.busyboyOwnerGatewayFunding = {
    loadedAt: Date.now(),
    ownerUserId,
    apiKey,
  };
}

export async function prepareOwnerGatewayFunding(): Promise<void> {
  const cached = fundingState.busyboyOwnerGatewayFunding;
  if (cached && Date.now() - cached.loadedAt < OWNER_KEY_TTL_MS) return;
  if (cached?.inflight) {
    await cached.inflight;
    return;
  }
  const inflight = loadOwnerFunding().finally(() => {
    const current = fundingState.busyboyOwnerGatewayFunding;
    if (current) delete current.inflight;
  });
  fundingState.busyboyOwnerGatewayFunding = {
    loadedAt: cached?.loadedAt ?? 0,
    ownerUserId: cached?.ownerUserId ?? null,
    apiKey: cached?.apiKey ?? null,
    inflight,
  };
  await inflight;
}
