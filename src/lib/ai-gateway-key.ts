import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { createScopedDb } from "./db/scoped";
import { GATEWAY_MODELS_URL } from "./models";
import {
  decryptSecret,
  encryptSecret,
  maskSecretSuffix,
} from "./settings-crypto";

export const AI_GATEWAY_API_KEY_MAX_CHARS = 256;
export const AI_GATEWAY_KEY_CREATE_URL =
  "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys%3FshowCreateKeyModal";

export type AiGatewayKeyStatus = {
  aiGatewayKeyConfigured: boolean;
  aiGatewayKeySuffix: string | null;
};

type UserGatewayKeyStore = {
  userId: string;
  apiKey?: string;
};

const userGatewayKeyStore = new AsyncLocalStorage<UserGatewayKeyStore>();

export function getCapturedUserGatewayApiKey(): string | undefined {
  const key = userGatewayKeyStore.getStore()?.apiKey?.trim();
  return key ? key : undefined;
}

export function getCapturedUserGatewayUserId(): string | undefined {
  const userId = userGatewayKeyStore.getStore()?.userId?.trim();
  return userId ? userId : undefined;
}

export function normalizeAiGatewayApiKey(
  value: string | null | undefined,
): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function validateAiGatewayApiKey(value: string): string | null {
  const key = value.trim();
  if (!key) return "AI Gateway API key is required";
  if (key.length > AI_GATEWAY_API_KEY_MAX_CHARS) {
    return `AI Gateway API key must be at most ${AI_GATEWAY_API_KEY_MAX_CHARS} characters`;
  }
  if (/\s/.test(key)) return "AI Gateway API key cannot contain whitespace";
  return null;
}

export function shouldVerifyGatewayApiKey(): boolean {
  if (process.env.BUSYBOY_SKIP_GATEWAY_KEY_VERIFY === "1") return false;
  if (process.env.VITEST === "true") return false;
  return true;
}

export async function verifyGatewayApiKey(
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchFn(GATEWAY_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch {
    throw new Error("Could not verify AI Gateway API key");
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error("Invalid AI Gateway API key");
  }
  if (!response.ok) {
    throw new Error(`Could not verify AI Gateway API key (${response.status})`);
  }
}

function statusFromEncrypted(
  encrypted: string | null | undefined,
): AiGatewayKeyStatus {
  if (!encrypted?.trim()) {
    return { aiGatewayKeyConfigured: false, aiGatewayKeySuffix: null };
  }
  try {
    const plaintext = decryptSecret(encrypted);
    return {
      aiGatewayKeyConfigured: true,
      aiGatewayKeySuffix: maskSecretSuffix(plaintext),
    };
  } catch {
    console.error("[busyboy] Failed to decrypt stored AI Gateway API key");
    return { aiGatewayKeyConfigured: true, aiGatewayKeySuffix: null };
  }
}

export async function getUserAiGatewayKeyStatus(
  userId: string,
): Promise<AiGatewayKeyStatus> {
  const row = await createScopedDb(userId).getUserSettings();
  return statusFromEncrypted(row?.aiGatewayApiKeyEnc);
}

export async function loadUserGatewayApiKey(
  userId: string,
): Promise<string | undefined> {
  const row = await createScopedDb(userId).getUserSettings();
  const encrypted = row?.aiGatewayApiKeyEnc?.trim();
  if (!encrypted) return undefined;
  const plaintext = decryptSecret(encrypted).trim();
  return plaintext ? plaintext : undefined;
}

export async function saveUserAiGatewayApiKey(
  userId: string,
  apiKey: string | null,
): Promise<AiGatewayKeyStatus> {
  const normalized = normalizeAiGatewayApiKey(apiKey);
  if (normalized) {
    const invalid = validateAiGatewayApiKey(normalized);
    if (invalid) throw new Error(invalid);
    if (shouldVerifyGatewayApiKey()) {
      await verifyGatewayApiKey(normalized);
    }
  }
  const encrypted = normalized ? encryptSecret(normalized) : null;
  const row = await createScopedDb(userId).upsertUserSettings({
    aiGatewayApiKeyEnc: encrypted,
  });
  return statusFromEncrypted(row.aiGatewayApiKeyEnc);
}

export async function runWithUserGatewayKey<T>(
  userId: string,
  work: () => Promise<T>,
): Promise<T> {
  const existing = userGatewayKeyStore.getStore();
  if (existing?.userId === userId) {
    return work();
  }
  const apiKey = await loadUserGatewayApiKey(userId);
  return userGatewayKeyStore.run({ userId, apiKey }, work);
}
